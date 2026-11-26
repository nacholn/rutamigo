# Deploy bundle: the files a server needs to run one release, tagged <env>-<sha> like the app
# images. The server's deploy gate pulls it, copies /bundle out and runs deploy.sh, so deploy
# keys never upload files (a leaked key can only redeploy builds CI already pushed).
# Ignore rules: bundle.Dockerfile.dockerignore (allowlist). Build context: repo root.
FROM scratch
COPY docker-compose.prod.yml docker-compose.pre.yml /bundle/
COPY scripts_prod/deploy.sh /bundle/deploy.sh
COPY nginx/ /bundle/nginx/
# Never run; `docker create` just needs a command.
CMD ["/bundle/none"]
