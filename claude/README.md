# Claude Code team setup

How Claude Code is set up to split development work across three models:

| Role | Model | Effort | File |
|---|---|---|---|
| Planning, structuring, overseeing | Opus (main session) | medium | `settings.json` |
| Coding and tactical work | `coder` agent, latest Sonnet | medium | `agents/coder.md` |
| Sub-agent tasks and grunt work | `grunt` agent, latest Haiku | high | `agents/grunt.md` |

`skills/dev-orchestrator/` is the playbook the main session follows: Opus sizes and plans the task, briefs `coder` for code changes and `grunt` for searches, test runs and mechanical edits, then checks the results. Only one agent runs at a time, to save usage.

The agents use the `sonnet` and `haiku` aliases, so they move to newer models as those come out.

## Install

```sh
mkdir -p ~/.claude/agents ~/.claude/skills
cp claude/agents/*.md ~/.claude/agents/
cp -r claude/skills/dev-orchestrator ~/.claude/skills/
# merge model + per-model effort into your existing settings (keeps everything else)
jq -s '.[0] * .[1]' ~/.claude/settings.json claude/settings.json > /tmp/settings.json && mv /tmp/settings.json ~/.claude/settings.json
```

If `~/.claude/settings.json` doesn't exist yet, copy `claude/settings.json` there instead. Restart Claude Code afterwards; it loads agents and effort levels at startup.
