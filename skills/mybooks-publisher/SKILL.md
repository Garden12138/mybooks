---
name: mybooks-publisher
description: 把虚构或已授权的稿件发布到本地 mybooks 书库。不读取私人令牌，不推送远端。
---

# 发布到 mybooks

使用仓库里的同一个出版模块。先预览，再写入本地演练库。

```bash
npm run mybooks -- init --library /tmp/mybooks-trial --local
npm run mybooks -- publish apps/reader/public/fixtures/library/books/demo-day-01.html --meta apps/reader/public/fixtures/library/books/demo-day-01.json --library /tmp/mybooks-trial --dry-run
npm run mybooks -- publish apps/reader/public/fixtures/library/books/demo-day-01.html --meta apps/reader/public/fixtures/library/books/demo-day-01.json --library /tmp/mybooks-trial
```

相同内容再执行一次应得到 `unchanged`。修订必须带 `--expected-revision`。不要把命令指向 `mybooks-library` 或 `mybooks-memory`。输出里的 `remoteVerified` 为 false 时，不能说已经推送到 GitHub。
