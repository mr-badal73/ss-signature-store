FROM eclipse-temurin:17-jdk AS build
WORKDIR /app
COPY server ./server
RUN mkdir -p out && javac --add-modules jdk.httpserver -d out server/StoreServer.java

FROM eclipse-temurin:17-jre
WORKDIR /app
COPY --from=build /app/out ./out
COPY public ./public
ENV HOST=0.0.0.0
CMD ["java", "--add-modules", "jdk.httpserver", "-cp", "out", "StoreServer"]
