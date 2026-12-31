#!/bin/sh
cd "$(dirname "$0")"
for t in tv1 tv2 tv3 tv4; do echo "== $t"; python3 $t.py 2>&1 | grep -v "HTTP/1.1"; done
echo "== tv5"; python3 tv5.py 8799 2>&1 | grep -v "HTTP/1.1"
for t in tv7 tv8 tv9b tv10 tv11 tv12 tv13; do echo "== $t"; python3 $t.py 2>&1 | grep -v "HTTP/1.1"; done
