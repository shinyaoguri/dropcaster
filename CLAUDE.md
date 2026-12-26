@AGENTS.md

共通の開発規約は [AGENTS.md](AGENTS.md) を参照する。

## Claude Code 固有

- コミットメッセージと PR 本文に、Claude のセッションへのリンク (`Claude-Session:` 行・`claude.ai/code/session_…`・
  「project thread」の `claude.ai/code/project/…`) を入れない。エージェントとモデルの署名は残す。
  `.claude/settings.json` の `attribution.sessionUrl` でも止めているが、Project のスレッドなど、この設定の一部しか読まれないセッションがある
