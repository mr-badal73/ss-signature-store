#!/bin/sh
cd "$(dirname "$0")"
export PORT=8001
exec java --add-modules jdk.httpserver server/StoreServer.java
