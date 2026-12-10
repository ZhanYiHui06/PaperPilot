# pp-outbox：服务器上的 PaperPilot 收件箱

在 GPU 服务器上跑实验的 agent（或训练脚本）用它记录实验结果。PaperPilot 会通过你自己的 SSH 把这些记录拉回本机，校验后入库。整个过程没有任何第三方服务器，数据只在你自己的机器之间流动。

- 只有一个文件 `pp_outbox.py`，只用 Python 标准库（Python 3.6+），不需要 pip，也不需要联网。
- 不监听端口，不需要任何密码或密钥。它只读写 `~/.paperpilot` 里的文件。
- 提供 MCP 服务（给 agent 用）和命令行（给训练脚本用）。
- 不能删除任何东西，也不能推进投稿进度。推进进度要在本机由你或本机的 agent 来做。

## 安装

PaperPilot 在「设置 → 远程服务器」绑定服务器时会自动装好：通过 SSH 把这个文件拷到服务器的 `~/.paperpilot/bin/pp-outbox`。

1. 点「添加服务器」，填名称、SSH 主机（`~/.ssh/config` 里的别名或 `user@host`），勾选允许这台服务器写入的项目。
2. 点「安装工具」。装好后会立刻同步一次，把勾选项目的名称和实验 ID 推到服务器上。
3. 之后 PaperPilot 打开时和每 5 分钟自动同步；也可以随时点「同步」。
4. 「设置 → Agent 接入」里的「允许 agent 写入」同样管远程服务器：关闭时，服务器上的记录会留在那里，打开后下次同步再导入。

解绑服务器不会删除服务器上的文件，已导入的改动也会保留。

也可以手动安装：

```sh
ssh gpu01 'mkdir -p ~/.paperpilot/bin'
scp remote/pp_outbox.py gpu01:~/.paperpilot/bin/pp-outbox
ssh gpu01 'chmod +x ~/.paperpilot/bin/pp-outbox && python3 ~/.paperpilot/bin/pp-outbox _version'
```

## 让服务器上的 agent 用上它

在服务器上运行（以 Claude Code 为例）：

```sh
claude mcp add --transport stdio --scope user paperpilot-outbox -- python3 ~/.paperpilot/bin/pp-outbox mcp
```

其他客户端照样配置：命令 `python3`，参数 `~/.paperpilot/bin/pp-outbox mcp`。

agent 能用的工具有 5 个：

- `list_projects`、`list_experiments`：读取 PaperPilot 推到服务器上的快照。快照里只有项目和实验的名称、ID、状态和结果表的列名，不含结果数值和笔记。
- `create_experiment`、`update_experiment`：写入记录，排队等 PaperPilot 同步。
- `get_outbox_status`：查看哪些记录还在排队、已导入、等你处理冲突或被拒，以及原因。

## 在训练脚本里直接用

```sh
PP=~/.paperpilot/bin/pp-outbox

# 新建实验，顺便写第一行结果；输出实验 ID
EXP=$(python3 $PP create --project <项目ID> --name "DiT-XL 消融" --type ablation \
      --method Full --metrics fid=2.27,is=278.2)

# 追加一行结果。指标按名字对应，顺序随意
python3 $PP add-result --experiment $EXP --method "w/o attn" --metrics is=201.5,fid=3.91

# 改状态或备注
python3 $PP set --experiment $EXP --status done

# 看看同步情况
python3 $PP status
```

项目 ID 可以用 `python3 $PP projects` 查看。

## 它是怎么工作的

```
~/.paperpilot/
  manifest.json       PaperPilot 推过来的快照
  outbox/tmp/         正在写的记录
  outbox/pending/     写好了，等 PaperPilot 拉取
  outbox/held/        有冲突，等你在 PaperPilot 里决定
  outbox/done/        已导入
  outbox/rejected/    被拒，旁边的 .reason.txt 写着原因
```

- 每条记录是一个 JSON 文件，先写到 `tmp/`，写完再改名移进 `pending/`。改名是原子操作，PaperPilot 不会读到写了一半的文件。多个 agent 同时写也不会冲突。
- PaperPilot 按顺序逐条导入，导入和“已导入”的标记在同一个本地事务里完成，然后才把文件移到 `done/`。如果中途断线，下次会重新拉到这条记录，但发现已经导入过，就直接跳过。所以每条记录只会生效一次。
- 改实验字段时，工具会自动带上版本号：用 PaperPilot 最近一次推送的版本，或者这台服务器自己上一条还没确认的记录。如果这期间你在本机改过这个实验，这条改动会进入「待处理」，由你决定用哪边的。追加结果行不会改动已有的行，所以不需要版本号，会直接导入。
- 导入的每一处改动都会标明来自哪台服务器、哪个 agent，你可以在项目概览里一键撤销。

## SSH 说明

PaperPilot 调用系统自带的 `ssh` 命令，所以会沿用你的 `~/.ssh/config`、跳板机（ProxyJump）、ssh-agent 和 known_hosts。自动同步时用 `BatchMode=yes`：只要 SSH 需要你输入什么，就直接失败，不会卡住。

- 第一次连某台服务器，请先在终端里手动 `ssh` 一次，确认主机指纹。
- 私钥有口令的话，需要启用 ssh-agent，否则自动同步会失败。
- **需要二次验证的集群**：自动同步做不到。可以在终端里开一个长连接，让 PaperPilot 复用它：

  ```
  # ~/.ssh/config
  Host gpu01
    ControlMaster auto
    ControlPath ~/.ssh/cm-%r@%h:%p
    ControlPersist 8h
  ```

  先在终端里 `ssh gpu01` 完成验证，之后 8 小时内 PaperPilot 都能直接同步。Windows 自带的 OpenSSH 不支持 ControlMaster，所以需要二次验证的集群暂时没法从 Windows 上的 PaperPilot 同步。
- **Windows**：系统自带 OpenSSH 客户端，但 ssh-agent 服务默认是关闭的。私钥有口令时，需要先在「服务」里启动 OpenSSH Authentication Agent。

## 测试

```sh
python3 -m unittest discover -s remote -p 'test_*.py'
```

`npm test` 也会运行这些测试。记录格式的校验在 Python（`pp_outbox.py`）和 TypeScript（`shared/agentRecord.ts`）里各有一份，两边都跑 `shared/__tests__/fixtures/records/` 里的同一批样例，保证接受和拒绝的记录一致。
