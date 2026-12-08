#!/usr/bin/env bash
# Rotate the LSE and Twelve Data API keys in .env without echoing them.
# ENV_FILE=/path/to/.env overrides the target (used by tests).
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
ENV_FILE="${ENV_FILE:-.env}"
[[ -f "$ENV_FILE" ]] || { echo "Eroare: $ENV_FILE nu există." >&2; exit 1; }

read_key() {
  local label="$1" value=""
  IFS= read -r -s -p "Cheie $label nouă (Enter = păstrează): " value; echo
  if [[ -n "$value" && ( "$value" == *[[:space:]]* || ${#value} -lt 8 || ${#value} -gt 256 ) ]]; then
    echo "Eroare: cheia $label are un format neașteptat." >&2
    exit 1
  fi
  REPLY="$value"
}

read_key LSE
new_lse="$REPLY"
read_key "Twelve Data"
new_td="$REPLY"

if [[ -z "$new_lse" && -z "$new_td" ]]; then
  echo "Nicio cheie introdusă; $ENV_FILE nu a fost modificat."
  exit 0
fi

tmp="$(mktemp "$ENV_FILE.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
chmod 600 "$tmp"

while IFS= read -r line || [[ -n "$line" ]]; do
  case "${line%%=*}" in
    LSE_API_KEY)         if [[ -n "$new_lse" ]]; then line="LSE_API_KEY=\"$new_lse\""; fi ;;
    TWELVE_DATA_API_KEY) if [[ -n "$new_td"  ]]; then line="TWELVE_DATA_API_KEY=\"$new_td\""; fi ;;
  esac
  printf '%s\n' "$line"
done < "$ENV_FILE" > "$tmp"

# Keys absent from the file are appended rather than silently dropped.
if [[ -n "$new_lse" ]] && ! grep -q '^LSE_API_KEY=' "$ENV_FILE"; then
  printf 'LSE_API_KEY="%s"\n' "$new_lse" >> "$tmp"
fi
if [[ -n "$new_td" ]] && ! grep -q '^TWELVE_DATA_API_KEY=' "$ENV_FILE"; then
  printf 'TWELVE_DATA_API_KEY="%s"\n' "$new_td" >> "$tmp"
fi

chmod 600 "$tmp"
mv -f "$tmp" "$ENV_FILE"
trap - EXIT
chmod 600 "$ENV_FILE"

if [[ -n "$new_lse" ]]; then echo "LSE_API_KEY actualizat (${#new_lse} caractere)."; fi
if [[ -n "$new_td" ]]; then echo "TWELVE_DATA_API_KEY actualizat (${#new_td} caractere)."; fi
echo "Scris în $ENV_FILE (600). Repornește serverul ca să folosească cheile noi."
