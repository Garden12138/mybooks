# mybooks
An open-source, local-first, cross-platform reader for AI-generated HTML content, with customizable bookshelves, offline reading, and GitHub sync.

## 快速开始

在 `mybooks` 目录：

```bash
npm install --cache .npm-cache
npm run dev
```

浏览器打开 `http://127.0.0.1:5173`。拆开信封，选择「先体验一下」。可以读《认知拓展》第一期，在书柜里长按报纸，点「完成」后刷新，位置还在。

```bash
npm test
npm run build
npm run preview
npm run mybooks -- init --library /tmp/mybooks-trial --local
```

示例书和底图只在本机演练。不要把它们写入 `mybooks-library` 或 `mybooks-memory`。真实 GitHub 写入需要私有目标和单独授权，应用不会索取令牌。

## Quick start

`npm run dev` serves the local reader. The sample study is fictional and stays in the browser. `remoteVerified` is false unless a future private-library check says otherwise. License remains for the repository owner to set.

## 状态

| 平台 | 这一版 |
|---|---|
| 本地 Web | 开发服务器与静态构建 |
| PWA | 相对路径与服务工作线程，只缓存同源静态资源 |
| macOS 安装包 | 需要另行完成 Tauri 签名构建 |
| iPhone / iPad | 浏览器尺寸可试，真机与签名未做 |
