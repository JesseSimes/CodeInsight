"""SASRec (Kang & McAuley, 2018): a small transformer that reads a user's solves in order and
predicts the next one. Trained with full cross-entropy over all problems, which works much better
than the original negative sampling (Klenitskiy & Vasilev, 2023). Runs on the GPU when there is one.
"""
import time

import numpy as np


class SASRec:
    def __init__(self, dim=64, layers=2, heads=2, max_len=100, dropout=0.2, epochs=20, batch=128, lr=1e-3,
                 seed=42, verbose=True):
        self.dim, self.layers, self.heads, self.max_len = dim, layers, heads, max_len
        self.dropout, self.epochs, self.batch, self.lr, self.seed = dropout, epochs, batch, lr, seed
        self.verbose = verbose
        self.history = []  # per-epoch (epoch, loss, val metric or None)

    def _sequences(self, split):
        """Each user's solves before the cutoff, oldest first, as item ids + 1 (0 is padding)."""
        train = split.train.sort_values(["user", "ts"], kind="stable")
        users = train["user"].to_numpy()
        items = train["item"].to_numpy() + 1
        cuts = np.flatnonzero(np.diff(users)) + 1
        return {int(u[0]): s for u, s in zip(np.split(users, cuts), np.split(items, cuts))}

    def _windows(self, seqs):
        """Training examples: every user's history cut into windows of max_len + 1, newest first."""
        out = []
        for s in seqs.values():
            for end in range(len(s), 1, -self.max_len):
                w = s[max(0, end - self.max_len - 1):end]
                out.append(np.pad(w, (self.max_len + 1 - len(w), 0)))
        return np.stack(out).astype(np.int64)

    def _build(self, n_items):
        import torch
        from torch import nn

        class Net(nn.Module):
            def __init__(s):
                super().__init__()
                s.item = nn.Embedding(n_items + 1, self.dim, padding_idx=0)
                s.pos = nn.Embedding(self.max_len, self.dim)
                layer = nn.TransformerEncoderLayer(self.dim, self.heads, self.dim * 4, self.dropout,
                                                   batch_first=True, norm_first=True, activation="gelu")
                s.encoder = nn.TransformerEncoder(layer, self.layers, enable_nested_tensor=False)
                s.norm = nn.LayerNorm(self.dim)
                s.drop = nn.Dropout(self.dropout)
                # Small starting values: with the output sharing these embeddings, unit-sized ones
                # make the first predictions wildly overconfident (loss ~50 instead of ~ln(items)).
                nn.init.normal_(s.item.weight, std=0.02)
                nn.init.normal_(s.pos.weight, std=0.02)
                with torch.no_grad():
                    s.item.weight[0].zero_()

            def forward(s, seq):
                L = seq.shape[1]
                h = s.item(seq) + s.pos(torch.arange(L, device=seq.device))
                # One mask for both rules: no looking ahead and no looking at padding. Every position
                # may still see itself, so a padding row is never fully masked: on the CPU a fully
                # masked row gives NaN, which then spreads to the real positions (the GPU gives 0).
                # Real positions see exactly what they did before, so trained models are unaffected.
                ahead = torch.triu(torch.ones(L, L, dtype=torch.bool, device=seq.device), 1)
                self_ = torch.eye(L, dtype=torch.bool, device=seq.device)
                mask = ahead | ((seq == 0)[:, None, :] & ~self_)
                h = s.encoder(s.drop(h), mask=mask.repeat_interleave(self.heads, dim=0))
                return s.norm(h)

            def logits(s, h):  # scores for every problem, sharing the input embeddings
                return h @ s.item.weight[1:].T

        return Net()

    def fit(self, split, items, val=None):
        """val: an optional (Split, evaluate) pair to score after every epoch, for choosing epochs."""
        import torch
        torch.manual_seed(self.seed)
        np.random.seed(self.seed)
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.n_items = split.n_items
        self.seqs = self._sequences(split)
        data = torch.from_numpy(self._windows(self.seqs))
        self.net = self._build(split.n_items).to(self.device)
        opt = torch.optim.AdamW(self.net.parameters(), lr=self.lr, weight_decay=0.01)
        amp = self.device == "cuda"
        scaler = torch.amp.GradScaler(enabled=amp)
        for epoch in range(1, self.epochs + 1):
            self.net.train()
            t, total, n = time.time(), 0.0, 0
            for idx in torch.randperm(len(data)).split(self.batch):
                batch = data[idx].to(self.device, non_blocking=True)
                seq, target = batch[:, :-1], batch[:, 1:]
                keep = target > 0
                with torch.autocast(self.device, dtype=torch.float16, enabled=amp):
                    h = self.net(seq)[keep]
                    loss = torch.nn.functional.cross_entropy(self.net.logits(h).float(), target[keep] - 1)
                opt.zero_grad(set_to_none=True)
                scaler.scale(loss).backward()
                scaler.step(opt)
                scaler.update()
                total += loss.item() * len(idx)
                n += len(idx)
            metric = None
            if val is not None:
                vsplit, evaluate = val
                metric = evaluate(self, vsplit)["ndcg@10"]
            self.history.append((epoch, total / n, metric))
            if self.verbose:
                print(f"    epoch {epoch:2d} loss {total / n:.3f}" + (f" val ndcg@10 {metric:.4f}" if metric is not None else "")
                      + f" ({time.time() - t:.0f}s)", flush=True)
        return self

    def score(self, users):
        import torch
        self.net.eval()
        rows = []
        for u in users:
            s = self.seqs.get(int(u), np.zeros(0, dtype=np.int64))[-self.max_len:]
            rows.append(np.pad(s, (self.max_len - len(s), 0)))
        out = []
        with torch.no_grad(), torch.autocast(self.device, dtype=torch.float16, enabled=self.device == "cuda"):
            for chunk in np.array_split(np.stack(rows), max(1, len(rows) // 512)):
                seq = torch.from_numpy(chunk.astype(np.int64)).to(self.device)
                h = self.net(seq)[:, -1]
                out.append(self.net.logits(h).float().cpu().numpy())
        return np.vstack(out)
