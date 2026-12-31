# 1.0.4 验证记录

## 从源码复现

在干净检出中执行 `npm ci`、`npm run build` 和 `npm test`，保留依赖安装脚本。构建会写出根目录的 `main.js`。测试逐字节核对根目录和安装目录的三个插件文件，并检查桌面和手机弹窗的高度声明。样式表还可用 Stylelint 的 `declaration-block-no-duplicate-properties` 规则检查。

GitHub 发布工作流使用独立的 Linux 构建任务，核对安装目录和手动安装包内的文件。发布任务为三个插件文件生成并验证来源证明。要在本地核实下载的文件，可在下载目录运行以下命令。

```sh
gh attestation verify main.js --repo jibinlonga/obsidian-github-sync
gh attestation verify manifest.json --repo jibinlonga/obsidian-github-sync
gh attestation verify styles.css --repo jibinlonga/obsidian-github-sync
```

## 目录清理回归

1.0.3 在手机模拟模式下删除仅在本机的测试笔记后，嵌套目录仍存在，之前遗留的空目录也没有出现在预览中。

在 360 × 640 触摸界面中检查默认不删除、只选已有空目录、返回取消、整库清理、恢复和预览后新增隐藏文件。对比隔离库的实际目录和文件内容。另用内存测试检查远端已有目录、忽略规则、独立仓库、未勾选文件、读取失败、备份失败和不同文件适配器的处理。

[手机清理预览](mobile-folders.png) · [确认清单](mobile-folders-confirm.png) · [执行结果](mobile-folders-done.png) · [恢复预览](mobile-folders-undo.png)

## 手动配置

已在 [设置 → Qing Git Sync](desktop-settings.png) 和 [手机连接设置](mobile-manual.png) 验证手动填写入口。测试库同时带有旧版安装预设和 Git 远端信息。首次打开时仓库地址、用户名、令牌均为空，分支默认 main。缺少 Gitee 地址、用户名或令牌时逐项提示，未发出请求。使用本机临时仓库验证保存和回读。新版本保留原设备已有的手动设置与恢复记录标识。

## 实际界面操作

在 Windows 上为 Obsidian 1.15.1 创建独立配置和示例库。用 Playwright 启动应用，点击信任测试库、启用插件。网络访问本机回环地址，后端为 Git 的 upload-pack 与 receive-pack，数据为示例笔记和二进制附件。

- 电脑点击左侧云朵，保存并测试连接，打开单篇预览，查看覆盖前后，确认推送后检查远端内容。搜索仅在云端的文件并拉取，恢复时确认删除刚新增的文件，再打开整库预览并取消。已核对取消后原文未改。
- 通过 [Obsidian 官方手机模拟模式](https://docs.obsidian.md/plugins/mobile) 和触摸输入，在 390 × 844 的屏幕打开笔记，点右上角菜单，进入轻同步。推送当前笔记、恢复云端、整库拉取 4 项，分别核对文件。输入错误地址后修正、重新连接。另检查 360 × 640 窄屏宽度及重复拉取时的已一致提示。
- 在 360 × 640 下，保存连接后原有的悬浮通知会暂时遮住弹窗标题和关闭按钮。现在连接结果显示在面板内，短屏缩小卡片间距，测试检查整库操作按钮与底部操作区没有重叠。连接测试后紧接着预览，同版本只下载一份快照。

[电脑操作面板](desktop-home.png) · [电脑内容对照](desktop-preview.png) · [手机菜单](mobile-menu.png) · [手机操作面板](mobile-home.png) · [360 像素窄屏](mobile-small.png) · [手机内容对照](mobile-preview.png) · [手机整库预览](mobile-batch.png)

## 自动化测试

运行 `npm test`。覆盖含中文路径和二进制附件的真实 Git 仓库，笔记库读写使用内存替身。检查单文件提交只改变所选路径、保留父提交与其他文件、默认保留目标端独有文件、可选删除和撤回、忽略规则、锁文件、文件名冲突、合并标记、并发变更、中途写入失败、备份失败以及连接错误处理。令牌检查使用随机生成的模拟凭据。

在 Windows 上复跑界面测试需要本机 Git、默认安装位置的 Obsidian、中文界面与可从 Node 解析的 Playwright。开发依赖安装完成后可另行在测试环境安装 Playwright。界面测试不会登录真实云端账号。

```sh
npm run build
node test/desktop.cjs
node test/desktop.cjs --mobile --folders
node test/desktop.cjs --settings
```

## 尚未覆盖

Android、iPhone 和 iPad 真机的文件权限、内存占用、输入法与切后台行为仍需在具体设备上验证。没有使用私人令牌在真实 Gitee 或 GitHub 上从插件执行推送。直接用 Git 或 GitHub 连接上传本项目不算作插件的联网测试。
