import { UsageError } from "../errors";
import type { CommandResult } from "./types";

/** Shell completion script for the given shell. */
export function runCompletionCommand(shell: string): CommandResult {
  const normalized = shell.toLowerCase();
  if (normalized === "bash") return { data: { shell: "bash" }, detail: [{ label: "Script", value: BASH_SCRIPT }] };
  if (normalized === "zsh") return { data: { shell: "zsh" }, detail: [{ label: "Script", value: ZSH_SCRIPT }] };
  if (normalized === "fish") return { data: { shell: "fish" }, detail: [{ label: "Script", value: FISH_SCRIPT }] };

  throw new UsageError(`Unsupported shell "${shell}". Supported: bash, zsh, fish.`);
}

const COMMANDS = [
  "search", "issue", "get", "comments", "worklog", "changelog", "transitions",
  "attachments", "attachment", "filters", "projects", "users", "versions",
  "me", "doctor", "config", "completion",
  "create", "transition", "comment", "assign", "worklog-add",
];

const OPTIONS = [
  "--config", "--fields", "--format", "--limit", "--start",
  "--comments", "--comments-limit", "--file", "--out", "--force",
  "--expand", "--audit-log", "--json-compact", "--verbose", "--help", "--version",
  "--yes", "--project", "--issue-type", "--summary", "--description",
  "--priority", "--assignee", "--labels", "--to", "--body", "--time", "--started",
];

const BASH_SCRIPT = `# jirab bash completion
_jirab() {
  local cur prev cmds opts
  cur="\${COMP_WORDS[COMP_CWORD]}"
  prev="\${COMP_WORDS[COMP_CWORD-1]}"
  cmds="${COMMANDS.join(" ")}"
  opts="${OPTIONS.join(" ")}"

  if [ "$COMP_CWORD" -eq 1 ]; then
    COMPREPLY=( $(compgen -W "$cmds" -- "$cur") )
    return
  fi

  case "$cur" in
    --*) COMPREPLY=( $(compgen -W "$opts" -- "$cur") ); return ;;
  esac

  case "\${COMP_WORDS[1]}" in
    config) COMPREPLY=( $(compgen -W "path" -- "$cur") ); return ;;
    completion) COMPREPLY=( $(compgen -W "bash zsh fish" -- "$cur") ); return ;;
  esac

  COMPREPLY=( $(compgen -W "$opts" -- "$cur") )
}
complete -F _jirab jirab`;

const ZSH_SCRIPT = `#compdef jirab
# jirab zsh completion
_jirab() {
  local -a cmds opts
  cmds=(${COMMANDS.join(" ")})
  opts=(${OPTIONS.join(" ")})

  if (( CURRENT == 2 )); then
    _describe 'command' cmds
    return
  fi

  if [[ $words[CURRENT] == --* ]]; then
    _describe 'option' opts
    return
  fi

  case $words[2] in
    config) _values 'action' 'path' ;;
    completion) _values 'shell' 'bash' 'zsh' 'fish' ;;
  esac
}
_jirab "$@"`;

const FISH_SCRIPT = `# jirab fish completion
complete -c jirab -n "__fish_use_subcommand" -a "${COMMANDS.join(" ")}" -d "jirab command"
complete -c jirab -n "__fish_seen_subcommand_from config" -a "path" -d "Print config path"
complete -c jirab -n "__fish_seen_subcommand_from completion" -a "bash zsh fish" -d "Shell"
${OPTIONS.map((o) => `complete -c jirab -l ${o.slice(2)}`).join("\n")}`;
