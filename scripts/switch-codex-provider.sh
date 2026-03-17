#!/usr/bin/env bash

set -euo pipefail

# Codex 配置目录与当前生效文件
CODEX_DIR="${HOME}/.codex"
CONFIG_FILE="${CODEX_DIR}/config.toml"
AUTH_FILE="${CODEX_DIR}/auth.json"

# 备份目录：
# - default/ 保存你原本的默认配置，供后续恢复
# - company-auth.json 保存最近一次输入的公司 API key，避免每次重复输入
STATE_DIR="${CODEX_DIR}/profile-switcher"
DEFAULT_BACKUP_DIR="${STATE_DIR}/default"
COMPANY_AUTH_BACKUP="${STATE_DIR}/company-auth.json"

# 公司代理配置常量
COMPANY_PROVIDER_NAME="jobmd"
COMPANY_BASE_URL="https://apache777-cx.hf.space/v1"
COMPANY_MODEL="gpt-5.3-codex"
DEFAULT_COMPANY_API_KEY="sk-5ae35558fe9cb97c2aac55203b6780c1"

usage() {
  cat <<'EOF'
Usage:
  ./scripts/switch-codex-provider.sh              # Interactive mode
  ./scripts/switch-codex-provider.sh --default    # Restore the backed up default profile
  ./scripts/switch-codex-provider.sh --company    # Switch to the company API profile
  ./scripts/switch-codex-provider.sh --help

Environment:
  CODEX_COMPANY_API_KEY    Company API key. If unset, the script will prompt for it.
EOF
}

log() {
  printf '[codex-switch] %s\n' "$1"
}

die() {
  printf '[codex-switch] %s\n' "$1" >&2
  exit 1
}

ensure_codex_dir() {
  mkdir -p "${CODEX_DIR}" "${STATE_DIR}"
}

backup_default_profile_if_needed() {
  # 首次切换到公司 API 时，备份你当前的默认配置。
  # 如果已经备份过，就不覆盖，避免把“公司配置”误备份成默认配置。
  mkdir -p "${DEFAULT_BACKUP_DIR}"

  if [[ -f "${DEFAULT_BACKUP_DIR}/config.toml" || -f "${DEFAULT_BACKUP_DIR}/auth.json" ]]; then
    return
  fi

  if [[ -f "${CONFIG_FILE}" ]]; then
    cp "${CONFIG_FILE}" "${DEFAULT_BACKUP_DIR}/config.toml"
  fi

  if [[ -f "${AUTH_FILE}" ]]; then
    cp "${AUTH_FILE}" "${DEFAULT_BACKUP_DIR}/auth.json"
  fi

  log "Backed up the current Codex profile to ${DEFAULT_BACKUP_DIR}"
}

restore_default_profile() {
  # 从首次备份的默认配置中恢复；如果当时某个文件不存在，这里也会删除当前对应文件。
  [[ -d "${DEFAULT_BACKUP_DIR}" ]] || die "No default backup found. Switch to the company profile once before restoring."
  [[ -f "${DEFAULT_BACKUP_DIR}/config.toml" || -f "${DEFAULT_BACKUP_DIR}/auth.json" ]] || die "Default backup is empty."

  mkdir -p "${CODEX_DIR}"

  if [[ -f "${DEFAULT_BACKUP_DIR}/config.toml" ]]; then
    cp "${DEFAULT_BACKUP_DIR}/config.toml" "${CONFIG_FILE}"
  else
    rm -f "${CONFIG_FILE}"
  fi

  if [[ -f "${DEFAULT_BACKUP_DIR}/auth.json" ]]; then
    cp "${DEFAULT_BACKUP_DIR}/auth.json" "${AUTH_FILE}"
  else
    rm -f "${AUTH_FILE}"
  fi

  log "Restored the default Codex profile."
}

prompt_api_key() {
  local api_key="${CODEX_COMPANY_API_KEY:-${DEFAULT_COMPANY_API_KEY}}"

  # 优先使用环境变量；否则使用脚本内置默认 key；两者都没有时再复用上一次保存的公司 key。
  if [[ -z "${api_key}" && -f "${COMPANY_AUTH_BACKUP}" ]]; then
    api_key="$(sed -n 's/.*"OPENAI_API_KEY"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "${COMPANY_AUTH_BACKUP}")"
  fi

  # 仍然为空时，再交互输入，且输入内容不回显。
  if [[ -z "${api_key}" ]]; then
    read -r -s -p "Enter the company API key: " api_key
    printf '\n'
  fi

  [[ -n "${api_key}" ]] || die "API key cannot be empty."
  printf '%s' "${api_key}"
}

write_company_config() {
  local api_key="$1"

  mkdir -p "${CODEX_DIR}"

  # 直接写入公司提供的 Codex 代理配置。
  cat > "${CONFIG_FILE}" <<EOF
disable_response_storage = true
model = "${COMPANY_MODEL}"
model_reasoning_effort = "xhigh"
model_provider = "${COMPANY_PROVIDER_NAME}"

[model_providers.${COMPANY_PROVIDER_NAME}]
base_url = "${COMPANY_BASE_URL}"
name = "${COMPANY_PROVIDER_NAME}"
requires_openai_auth = true
wire_api = "responses"

[features]
multi_agent = true
collaboration_modes = true
unified_exec = true
steer = true
EOF

  cat > "${AUTH_FILE}" <<EOF
{
  "auth_mode": "apikey",
  "OPENAI_API_KEY": "${api_key}"
}
EOF

  # 保存一份公司 auth，后续再次切换时可直接复用 key。
  cp "${AUTH_FILE}" "${COMPANY_AUTH_BACKUP}"
  log "Switched Codex to the company API profile."
}

select_mode() {
  # 交互式模式：在“恢复默认配置”和“切换公司 API”之间二选一。
  printf 'Choose a profile:\n' >&2
  printf '  1) Default profile\n' >&2
  printf '  2) Company API profile\n' >&2
  printf 'Enter 1 or 2: ' >&2
  read -r selection

  case "${selection}" in
    1) printf 'default' ;;
    2) printf 'company' ;;
    *) die "Invalid selection: ${selection}" ;;
  esac
}

main() {
  local mode=""
  case "${1:-}" in
    --default) mode="default" ;;
    --company) mode="company" ;;
    --help|-h) usage; exit 0 ;;
    "") mode="$(select_mode)" ;;
    *) usage; die "Unknown argument: ${1}" ;;
  esac

  ensure_codex_dir

  # 按文档要求，切换前需要彻底退出桌面端，否则可能被客户端覆盖配置。
  log "Make sure the Codex desktop app is fully closed before switching profiles."

  case "${mode}" in
    default)
      restore_default_profile
      ;;
    company)
      backup_default_profile_if_needed
      write_company_config "$(prompt_api_key)"
      ;;
    *)
      die "Unsupported mode: ${mode}"
      ;;
  esac
}

if [[ $# -gt 0 ]]; then
  main "$@"
else
  main
fi
