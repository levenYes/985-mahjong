"""Only an owned generation can be modified. DNS is always add/delete by exact ID."""
import hashlib, json, re, subprocess, time

SG='os_asia_sg'
REGION='ap-southeast-1'
ORIGIN='cn-shenzhen'
TTL=600
COMPONENTS=[
    ('set','IpSets','IpSetId'),
    ('listener','Listeners','ListenerId'),
    ('group','EndpointGroups','EndpointGroupId')
]
class Drift(Exception):pass
def require(condition):
    if not condition:raise Drift('configuration mismatch')
def nonce(s,key):
    return hashlib.sha256((s['name']+'/'+key).encode()).hexdigest()[:32]
def iso(stamp):
    return time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime(stamp))
def guard_record(d,cfg,address):
    require(cfg['rr']=='sg985')
    require(d['RR']==cfg['rr'] and d['Type']=='A' and d['Line']==SG and d['Value']==address
        and d['RecordId']!=cfg['baseline'] and d.get('DomainName',cfg['domain'])==cfg['domain']
        and d['TTL']==TTL and d['Status']=='ENABLE')
def expiry(s,cfg):
    """Independent OOS fallback, fixed IDs only. Started again with DNS guards at cutover."""
    require(cfg['rr']=='sg985')
    a=s['id']
    require(a!=cfg['trial']['id'] and re.fullmatch(r'mj985-sg-[0-9a-f]{20}',s['name']))
    tasks=[]
    def add(name,action,**props):
        tasks.append(dict(Name=name,Action='ACS::'+action,Properties=props))
    def wait(name,service,api,params,jq,expected):
        add(name,'WaitFor',Service=service,API=api,Parameters=params,PropertySelector=jq,DesiredValues=[expected])
    def execute(name,service,api,params):
        add(name,'ExecuteAPI',Service=service,API=api,Parameters=params)
    def args(**kw):return dict(RegionId='cn-hangzhou',**kw)
    add('limit','Sleep',EndDate=iso(s['until']+60))
    wait('owned','Ga','DescribeAccelerator',args(AcceleratorId=a),'.Name',s['name'])
    for i,(ip,rid) in enumerate(s.get('records',{}).items()):
        require(ip in s['ips'] and rid!=cfg['baseline'] and rid not in cfg['trialRecords'])
        wait('guard'+str(i),'Alidns','DescribeDomainRecordInfo',dict(RecordId=rid),
             '. | [.DomainName,.RR,.Line,.Type,.Value] | join(":")',':'.join([cfg['domain'],cfg['rr'],SG,'A',ip]))
    for i,rid in enumerate(s.get('records',{}).values()):
        execute('removeLine'+str(i),'Alidns','DeleteDomainRecord',dict(RecordId=rid))
    add('drain','Sleep',Duration='PT12M')
    for key,kind,field in reversed(COMPONENTS):
        if key not in s:continue
        require(s[key]!=cfg['trial'][key])
        params=args(AcceleratorId=a,**{field:s[key]}) if key!='set' else args(IpSetIds=[s[key]])
        execute('remove'+kind,'Ga','Delete'+(kind[:-1] if key!='set' else kind),params)
        wait('gone'+kind,'Ga','List'+kind,args(AcceleratorId=a),'.'+kind+' | length | tostring','0')
    execute('release','Ga','DeleteAccelerator',args(AcceleratorId=a))
    wait('gone','Ga','ListAccelerators',args(AcceleratorId=a),'.Accelerators | length | tostring','0')
    return dict(FormatVersion='OOS-2019-06-01',Description='985 Singapore session deadline',Tasks=tasks)

class Provider:
    def __init__(self,cloud,cfg):
        require(cfg['rr']=='sg985')
        self.call=cloud.call
        self.cfg=cfg
    def ga(self,method,**kw):return self.call('ga',method,**kw)
    def gate(self,s):
        rows=self.ga('ListAccelerators',AcceleratorId=s['id'])['Accelerators']
        if not rows:return None
        require(len(rows)==1)
        d=rows[0]
        require(d['AcceleratorId']==s['id'] and d['Name']==s['name'] and d['InstanceChargeType']=='POSTPAY'
                and d['BandwidthBillingType']=='CDT' and d['CrossBorderMode']=='bgpPro')
        return d
    def names(self):
        x=self.ga('ListAccelerators',PageSize=50)
        require(x['TotalCount']==len(x['Accelerators']))
        return [r for r in x['Accelerators'] if r['Name'].startswith('mj985-sg-')]
    def dns(self):
        c=self.cfg
        result=self.call('dns','DescribeDomainRecords',DomainName=c['domain'],RRKeyWord=c['rr'],PageSize=500)
        rows=result['DomainRecords']['Record']
        require(len(rows)==result['TotalCount'])
        rows=[r for r in rows if r['RR']==c['rr']]
        base=[r for r in rows if r['Line']=='default']
        require(len(base)==1 and base[0]['RecordId']==c['baseline'] and base[0]['Type']=='A'
                and base[0]['Value']==c['public'] and base[0]['Status']=='ENABLE')
        require(all(r['Line'] in ('default',SG) for r in rows))
        return [r for r in rows if r['Line']==SG]
    def lines(self,s):
        rows=self.dns()
        owned=s.get('records',{})
        for d in rows:
            guard_record(d,self.cfg,d['Value'])
            require(d['Value'] in s.get('ips',[]) and owned.get(d['Value'])==d['RecordId'])
        return rows
    def part(self,s,key):
        _,kind,field=next(p for p in COMPONENTS if p[0]==key)
        result=self.ga('List'+kind,AcceleratorId=s['id'])
        rows=result[kind]
        require(len(rows)==result['TotalCount'] and len(rows)<=1)
        if not rows:return None
        r=rows[0]
        require(s.get(key,r[field])==r[field] and r[field]!=self.cfg['trial'][key])
        if key=='set':
            require(r['AccelerateRegionId']==REGION and r['IspType']=='BGP' and r['Bandwidth']==5)
        elif key=='listener':
            require(r['Name']==s['name'] and r['Protocol'].lower()=='tcp' and
                    sorted((p['FromPort'],p['ToPort']) for p in r['PortRanges'])==[(80,80),(443,443)])
        else:
            require(r['Name']==s['name'] and r['ListenerId']==s['listener'] and r['EndpointGroupRegion']==ORIGIN)
            es=r['EndpointConfigurations']
            require(len(es)==1 and es[0]['Type']=='ECS' and es[0]['Endpoint']==self.cfg['origin'])
        return r
    def create_part(self,s,key):
        a=s['id']
        args=dict(AcceleratorId=a,ClientToken=nonce(s,key))
        if key=='set':
            return self.ga('CreateIpSets',**args,**{'AccelerateRegion.1.AccelerateRegionId':REGION,
                'AccelerateRegion.1.IspType':'BGP','AccelerateRegion.1.IpVersion':'IPv4',
                'AccelerateRegion.1.Bandwidth':5})['IpSets'][0]['IpSetId']
        if key=='listener':
            return self.ga('CreateListener',**args,Name=s['name'],Protocol='tcp',**{
                'PortRanges.1.FromPort':443,'PortRanges.1.ToPort':443,
                'PortRanges.2.FromPort':80,'PortRanges.2.ToPort':80})['ListenerId']
        return self.ga('CreateEndpointGroup',**args,Name=s['name'],ListenerId=s['listener'],
            EndpointGroupRegion=ORIGIN,HealthCheckEnabled=True,HealthCheckProtocol='tcp',HealthCheckPort=443,
            HealthCheckIntervalSeconds=10,ThresholdCount=3,**{'EndpointConfigurations.1.Type':'ECS',
            'EndpointConfigurations.1.Endpoint':self.cfg['origin'],'EndpointConfigurations.1.Weight':100})['EndpointGroupId']
    def health(self,s):
        return self.ga('GetHealthStatus',AcceleratorId=s['id'],ListenerId=s['listener'])['HealthStatus'].lower()=='normal'
    def probe(self,ip):
        import ipaddress
        require(ipaddress.ip_address(ip).is_global)
        host=self.cfg['rr']+'.'+self.cfg['domain']
        for method in ('GET','POST'):
            r=subprocess.run(['/usr/bin/curl','-q','--noproxy','*','--max-time','6.5','--resolve',host+':443:'+ip,
                '-fs','-X',method,'https://'+host+'/985-score/api/health','-w','%{http_code}:%header{x-985-path}'],capture_output=True)
            if r.returncode or r.stdout.strip()!=b'{"ok":true}200:sg':return False
        return True
    def add(self,ip):
        return self.call('dns','AddDomainRecord',DomainName=self.cfg['domain'],RR=self.cfg['rr'],
            Type='A',Value=ip,Line=SG,TTL=TTL)['RecordId']
    def drop(self,d):
        guard_record(self.call('dns','DescribeDomainRecordInfo',RecordId=d['RecordId']),self.cfg,d['Value'])
        require(d['RecordId'] not in self.cfg['trialRecords'])
        self.call('dns','DeleteDomainRecord',RecordId=d['RecordId'])
    def remove(self,s,key):
        a=s['id']
        if key=='group':self.ga('DeleteEndpointGroup',AcceleratorId=a,EndpointGroupId=s[key])
        elif key=='listener':self.ga('DeleteListener',AcceleratorId=a,ListenerId=s[key])
        elif key=='set':self.ga('DeleteIpSets',**{'IpSetIds.1':s[key]})
        elif key=='id':self.ga('DeleteAccelerator',AcceleratorId=a)
    def arm(self,s):
        t=expiry(s,self.cfg)
        out=self.call('oos','StartExecution',TemplateContent=t,Mode='Automatic',SafetyCheck='Skip',
                      Description='985 managed expiry '+s['name'],ClientToken=nonce(s,'deadline'))
        return out['Execution']['ExecutionId']
    def armed(self,s):
        e=self.call('oos','ListExecutions',ExecutionId=s['job'])['Executions'][0]
        require(e['Status'] in ('Started','Running','Waiting'))
        if e['Status']!='Waiting':return False
        raw=self.call('oos','GetExecutionTemplate',ExecutionId=s['job'])['Content']
        require(json.loads(raw)['Tasks']==expiry(s,self.cfg)['Tasks'])
        return True
    def traffic(self,s,now):
        start=int(s.get('cursor',s['created']))//60*60
        end=min(start+6*3600,(now-240)//60*60)
        if end<=start:return {}
        total=0
        for metric in ('GaIpInBps','GaIpOutBps'):
            r=self.call('cms','DescribeMetricList',MetricName=metric,Namespace='acs_global_acceleration',
                        Period=60,Dimensions=[{'instanceId':s['id']}],StartTime=start*1000,
                        EndTime=end*1000,Length=1000)
            rows=json.loads(r['Datapoints'] or '[]')
            for x in rows:
                if start<=x['timestamp']/1000<end and x['instanceId']==s['id'] and x['regionId']==REGION:
                    total+=x['Average']*60/8
        return dict(cursor=end,measured=end,mb=round(s.get('mb',0)+total/1e6,4))
