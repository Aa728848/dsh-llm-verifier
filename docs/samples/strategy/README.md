# 策略评测样本（已归档）

自动路由、过程选优与 Team 自动门控已移除，`scripts/eval-replay.mjs` 不再读取本目录的样本。

当前离线回放只做两件事：按不同阈值重放已记录的 `verifier_current_session` 判决，以及用当前解析器重放已捕获的判官回答。
