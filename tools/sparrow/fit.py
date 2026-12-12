"""Fit the two probabilities used by the discard policy on simulated labels."""
import json
import sys
from pathlib import Path

import numpy as np
import torch
from torch import nn

torch.manual_seed(985)
torch.set_num_threads(4)
model = nn.Sequential(nn.Linear(22, 20), nn.ReLU(), nn.Linear(20, 12),
                      nn.ReLU(), nn.Linear(12, 2))
opt = torch.optim.Adam(model.parameters(), lr=0.009)
loss_fn = nn.BCEWithLogitsLoss()
raw = np.concatenate([np.fromfile(p, dtype=np.uint8).reshape(-1, 24)
                      for p in sorted(Path(sys.argv[1]).glob('*.bin'))])
rows = torch.from_numpy(raw).float()
rows[:, :22] /= 100
train, valid = rows[:-200000], rows[-200000:]
print(len(rows), valid[:, 22:].mean(0))
for epoch in range(9):
    if epoch == 6:
        opt.param_groups[0]['lr'] = 0.002
    for ids in torch.randperm(len(train)).split(4096):
        batch = train[ids]
        opt.zero_grad()
        loss = loss_fn(model(batch[:, :22]), batch[:, 22:])
        loss.backward()
        opt.step()
    with torch.no_grad():
        y = model(valid[:, :22])
        print(epoch, loss_fn(y, valid[:, 22:]).item(), y.sigmoid().mean(0), flush=True)
params = [np.round(p.detach().numpy().astype(float), 6).tolist()
          for p in model.parameters()]
Path(__file__).with_name('risk.json').write_text(json.dumps(params) + '\n')
