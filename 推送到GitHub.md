# 推送到 GitHub 私有仓库 —— 操作指南

你的本地仓库已经准备就绪：10 个提交、分支 `main`、没有远程仓库。
下面按顺序做，大约 5 分钟。

---

## 第 1 步：在 GitHub 创建一个私有仓库

1. 打开 https://github.com/new
2. 填写：
   - **Repository name**：`three-room-viewer`（或你喜欢的名字）
   - **Description**：（可选）3D 房间交互展示
   - **Visibility**：选 **Private** ← 私有，只有你自己能看
3. **不要**勾选 "Add a README file"、"Add .gitignore"、"Choose a license"
   （勾了会产生额外提交，导致推送冲突）
4. 点 **Create repository**
5. 创建后页面会显示仓库地址，形如：
   `https://github.com/你的用户名/three-room-viewer.git`
   **把这个地址记下来**

---

## 第 2 步：生成 Personal Access Token（PAT）

GitHub 从 2021 年起不再支持密码推送，必须用 Token。

1. 打开 https://github.com/settings/tokens?type=beta
2. 点 **Generate new token**
3. 填写：
   - **Token name**：`room-backup`
   - **Expiration**：建议 90 days（过期后重新生成即可）
   - **Repository access**：选 **Only select repositories** → 选刚建的 `three-room-viewer`
   - **Permissions** → 展开 **Repository permissions**：
     - **Contents**：改为 **Read and write** ← 必须
     - **Metadata**：保持 **Read-only**（自动勾选）
4. 点 **Generate token**
5. **立刻复制**页面上的 Token（形如 `github_pat_xxxxx...`）
   ⚠️ 离开页面后就再也看不到了，务必先存到安全的地方

---

## 第 3 步：关联远程仓库并推送

打开命令行（在 `E:\room` 目录下），依次执行——

把下面的 `你的用户名` 和 `你的仓库名` 替换成实际值：

```
git remote add origin https://github.com/你的用户名/three-room-viewer.git
git push -u origin main
```

推送时会提示输入凭据：
- **Username**：填你的 GitHub 用户名
- **Password**：**粘贴刚才生成的 Token**（不是账号密码！）

> Windows 上通常会弹出图形化的凭据窗口，同样填用户名 + Token。
> 第一次填完后系统会记住，以后不用再填。

---

## 验证成功

推送完成后：
- 打开 `https://github.com/你的用户名/three-room-viewer`
- 应该能看到全部代码、10 条提交记录
- 仓库名旁边有一个 **Private** 标签 = 私有仓库，别人访问会 404

之后每次改完代码，备份只需两条命令：
```
git add -A
git commit -m "说明这次改了什么"
git push
```

---

## 常见问题

**Q：推送时提示 `Authentication failed`？**
Token 没用对。注意：Password 处必须粘 Token，不是 GitHub 登录密码。

**Q：提示 `failed to push some refs` / 被拒绝？**
创建仓库时勾了 README/gitignore，产生了远程提交。执行：
```
git pull --rebase origin main
git push -u origin main
```

**Q：仓库太大推不上去？**
你的仓库约 60MB，`room.glb` 是 12.8MB，未超 GitHub 限制（单文件 100MB），正常可推。

**Q：Token 泄露了怎么办？**
立刻到 https://github.com/settings/tokens 删除该 Token，重新生成一个。

**Q：想彻底删掉远程关联（回到本地状态）？**
```
git remote remove origin
```
