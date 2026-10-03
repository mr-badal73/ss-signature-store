#!/bin/sh
cd "$(dirname "$0")"
exec java --add-modules jdk.httpserver server/StoreServer.java
