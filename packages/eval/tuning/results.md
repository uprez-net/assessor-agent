# Tuning: 2 runs on 21 controls

Controls: ISM-0041, ISM-0043, ISM-0123, ISM-0252, ISM-0428, ISM-0430, ISM-0580, ISM-0843, ISM-0859, ISM-0974, ISM-1173, ISM-1175, ISM-1404, ISM-1490, ISM-1507, ISM-1511, ISM-1515, ISM-1546, ISM-1647, ISM-1648, ISM-1690

| Entry | Tier | Model | Prompt | Outcome agreement | False "Effective" rate | False "Effective" rate (PRD target) | Citation precision | Citation recall | Gap recall (controls) | Gap recall (rule findings) | Rule finding precision | Guard failure rate | Left for the assessor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gemini | hosted | gemini-3.1-flash-lite | propose@1 | 57.1% | 70.0% | 4.8% | 27.3% | 36.6% | 33.3% | not measured | not measured | 2.1% | 0.0% |
| gemini | hosted | gemini-3.1-flash-lite | propose@2 | 61.9% | 80.0% | 9.5% | 28.6% | 39.0% | 22.2% | not measured | not measured | 2.1% | 0.0% |

## Defaults per tier

| Tier | Default | Prompt | Status | Basis | Candidates and reasons |
|---|---|---|---|---|---|
| laptop | any model the suite passes | propose@1 | provisional | BUILD-SPEC starting list: a 20B to 30B open-weight model in 4-bit; no recorded run yet | none |
| gpu-server | any model the suite passes | propose@1 | provisional | BUILD-SPEC starting list: a 70B to 120B open-weight model; no recorded run yet | none |
| weak-laptop | rules only | propose@1 | provisional | BUILD-SPEC: rules-only mode, plus a small model for aa ask; no recorded run yet | none |
| hosted | rules only | propose@1 | recorded | No candidate met the targets on the synthetic pack: rules-only until one does | gemini propose@1: false-effective-over-target, gap-recall-under-target, gemini propose@2: false-effective-over-target, gap-recall-under-target |
