# Qing Git Sync

Qing Git Sync lets you choose which version of a note to keep when you edit it on two devices. You can pull a single file from GitHub or Gitee, push your local copy, or review changes across the whole vault. The plugin works on desktop and mobile without a separate Git installation. The interface is in Simplified Chinese.

[中文使用指南](README.zh-CN.md) · [Download the installation ZIP](https://github.com/jibinlonga/obsidian-github-sync/raw/refs/tags/1.0.4/release/qing-sync-1.0.4.zip) · [GitHub release](https://github.com/jibinlonga/obsidian-github-sync/releases/tag/1.0.4)

## Set up your first device

1. Back up your vault and choose a GitHub or Gitee repository with at least one commit. Use a private repository for personal notes. Pause other tools that sync the same files.
2. Use Obsidian 1.11.4 or later. For manual installation, extract the ZIP and copy the `qing-sync` folder into `.obsidian/plugins/` in your vault. Alternatively, place the three files from the [release](https://github.com/jibinlonga/obsidian-github-sync/releases/tag/1.0.4) in `.obsidian/plugins/qing-sync/`. Enable **Qing Git Sync** in **Settings → Community plugins**.
3. Open **Settings → Qing Git Sync** and enter your repository's HTTPS URL, branch and account details. Gitee requires a username and a personal access token. Public GitHub repositories allow anonymous reads. For pushes, grant the token write access to the target repository. Keep credentials out of the URL.
4. Choose **保存并测试连接** (save and test). The connection test checks read access. Repeat setup on each device. Keep Obsidian in the foreground while syncing on mobile.

## Try one note first

On desktop, open the note and click the cloud icon. On mobile, open the note menu **⋮** and select **轻同步**. You can also search for **Qing Git Sync** in the command palette.

| Goal | Controls |
| --- | --- |
| Send the current note to the repository | 当前文件 → 推送到云端 |
| Replace the current note with its remote copy | 当前文件 → 拉取到本机 |
| Download a file missing from this device | 查找单个文件 → search by name or path → 拉取 |
| Select several changes | 整个笔记库 → choose a direction → select files in the preview |
| Undo a change on the device where you made it | 恢复 → select a record → preview and confirm |

For example, if you edited note A on your phone and note B on your computer, push A from your phone and B from your computer before pulling the other note on each device. If both devices edited the same note, compare the versions before choosing one. The text preview shows only the first 4,096 bytes.

### What changes when you confirm

- A pull writes the selected files to the vault. A push creates a new commit on top of the remote branch. Existing Git history is preserved. The plugin does not merge text or reset your local Git checkout.
- A whole-vault operation can overwrite files with matching paths. Files found only at the destination are kept by default. Deleting them requires opting in, reviewing the paths and confirming again. Renames may appear as a new path and an old path.
- If a selected file or the remote branch changes after preview, start a fresh preview. After a connection failure, check the remote state before retrying a push.

### Clean up leftover folders on mobile

Choose **整个笔记库 → 拉取到本机** to preview a whole-vault pull. Deletions start unchecked. If you only want to remove old empty folders, use **只选已有空目录** to clear all other selections. If only empty folders appear, select them individually or use the deletion checkbox. Git normally does not track empty folders, so leave any local placeholders you want to keep unchecked.

To also remove local-only files, select **同时删除仅在本机的…** and review the exact paths before confirming. Folder paths end in `/`. The plugin checks selected folders from the deepest level up after processing files. Folders with remaining content are kept. Use **恢复** on the same device to restore files and empty folders. Single-file pulls and pushes do not clean up local folders.

[Mobile preview](docs/mobile-folders.png) · [Confirmation](docs/mobile-folders-confirm.png) · [Restore](docs/mobile-folders-undo.png)

## Network, storage and limits

The plugin connects to the configured GitHub or Gitee repository when you request an operation. It uses Obsidian's network API and isomorphic-git. There is no scheduled sync or analytics. Obsidian's secret storage holds your token. Connection settings are local to the vault on each device.

The last 15 operations have local recovery records in IndexedDB. These can contain unencrypted notes and attachments. Clearing app data can erase them. Recovery skips files that changed again. Restoring a remote version creates another commit.

Hidden paths such as `.obsidian` and `.git` are excluded. The plugin respects ignore rules and skips common key files and notes with merge markers. Check previews for sensitive content in ordinary notes.

Even a single-file operation may download a snapshot of the branch. Individual responses, local files and the combined changes each have a 64 MiB limit. Large repositories can exceed a phone's available memory. Git LFS objects, submodules, SSH and initializing empty repositories are unsupported.

## Build and test

Use Node.js 24, npm and Git. From a clean checkout run

```sh
npm ci
npm run build
npm test
```

The build writes `main.js` at the project root and copies the installable files to `release/qing-sync/`. Tests use temporary Git repositories under `qa/`. See the [verification notes](docs/verification.md) for desktop and mobile test coverage.

Released under the [MIT license](LICENSE). Third-party [notices](release/qing-sync/NOTICE.txt) are also included in the JavaScript bundle.
