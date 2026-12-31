#!/bin/zsh
# Bấm đúp để chạy web và mở bằng Chrome. Đóng cửa sổ này là tắt web.
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
[ -d node_modules ] || npm install
(sleep 1; open -a "Google Chrome" http://localhost:8799 || open http://localhost:8799) &
curl -s -o /dev/null http://localhost:8799 && { echo "Web đang chạy sẵn rồi."; wait; exit 0; }
exec node server.js
