# 晴途行程

城市地图和城市搜索取自归档的晴途 v1。搜索支持中文名与拼音，地图使用本地坐标和示意网格。

## 启动

需要 Node.js 22 或更新版本。

~~~sh
npm ci
npm start
~~~

浏览器打开 http://127.0.0.1:3000 。网页静态文件位于 docs/。

## 上游

采用晴途 v1 的 main 提交 0f36cf01d373a962a81074f90418076c47cd9a3e。沿用城市坐标、城市搜索思路与地图投影。原公开源码缺少 SQLite 数据文件与部分前端资产。当前版本使用独立的静态页面和 Express 入口，保留上游 MIT 许可证与 SOLCAT 版权声明。[固定版本](https://github.com/solcat1007/qingtu-travel/tree/0f36cf01d373a962a81074f90418076c47cd9a3e)
