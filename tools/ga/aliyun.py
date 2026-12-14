"""Small RPC client for the Singapore GA controller. Send signatures only over TLS."""
import base64
import hashlib
import hmac
import json
import re
import time
import uuid
from urllib import request, parse, error

SERVICES = {
    'ga': ('ga.cn-hangzhou', '2019-11-20', 'cn-hangzhou',
           'CreateAccelerator DescribeAccelerator ListAccelerators UpdateAcceleratorCrossBorderStatus '
           'CreateIpSets DescribeIpSet ListIpSets CreateListener DescribeListener ListListeners '
           'CreateEndpointGroup DescribeEndpointGroup ListEndpointGroups GetHealthStatus '
           'DeleteIpSets DeleteEndpointGroup DeleteListener DeleteAccelerator'),
    'dns': ('alidns', '2015-01-09', 'cn-hangzhou',
            'DescribeDomainRecords DescribeDomainRecordInfo AddDomainRecord DeleteDomainRecord'),
    'ecs': ('ecs.cn-shenzhen', '2014-05-26', 'cn-shenzhen', 'DescribeNetworkInterfaces'),
    'cms': ('metrics.cn-hangzhou', '2019-01-01', 'cn-hangzhou', 'DescribeMetricList'),
    'oos': ('oos.cn-hangzhou', '2019-06-01', 'cn-hangzhou',
            'ValidateTemplateContent StartExecution ListExecutions GetExecutionTemplate ListTaskExecutions')
}

class CloudError(Exception):
    pass

def encoded(s):
    return parse.quote(str(s),safe='-_.~')

class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None

class Cloud:
    def __init__(self, pair):
        self.key,self.secret=pair
        self.http=request.build_opener(request.ProxyHandler({}),NoRedirect())

    def call(self,service,method,**kwargs):
        host,version,region,actions=SERVICES[service]
        if method not in actions.split():
            raise ValueError('unsupported operation')
        args={k:(v if isinstance(v,str) else json.dumps(v,separators=(',',':'))) for k,v in kwargs.items()}
        args.update(Action=method,Version=version,RegionId=region,Format='JSON',
                    SignatureMethod='HMAC-SHA1',SignatureVersion='1.0',AccessKeyId=self.key,
                    Timestamp=time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()),SignatureNonce=uuid.uuid4().hex)
        query='&'.join(encoded(k)+'='+encoded(v) for k,v in sorted(args.items()))
        digest=hmac.new((self.secret+'&').encode(),('POST&%2F&'+encoded(query)).encode(),hashlib.sha1).digest()
        data=('Signature='+encoded(base64.b64encode(digest).decode())+'&'+query).encode()
        try:
            with self.http.open('https://'+host+'.aliyuncs.com/',data,timeout=12) as r:
                out=json.load(r)
        except error.HTTPError as e:
            try:out=json.load(e)
            except ValueError:out={'Code':'http'+str(e.code)}
        except (OSError,ValueError):
            raise CloudError(method,'transport') from None
        if 'Code' in out and str(out['Code']) not in ('200','Success') or out.get('Success') is False:
            code=str(out.get('Code','failed'))
            raise CloudError(method,code if re.fullmatch(r'[A-Za-z0-9_.-]{1,100}',code) else 'failed')
        return out
