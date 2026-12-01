# 0006. Any OpenAI-compatible model

1 December 2026. Decided by the maintainer.

People give an API address, a model name and a key. Company names only fill in the address.

- Hosts that the code knows are called as before, through the proxy that allows named hosts.
- Any other host is called by `model-relay`. It has no PDF code and holds no provider key or shared key. Its proxy, `egress-open`, allows HTTPS on port 443 to public names only.
- `registry-ws` signs a ticket for each run that names the host. `registry-ws` and `model-relay` hold the key. The part that reads PDFs can pass the ticket on but cannot make one, so a hostile paper cannot choose where data goes.
- Private, link-local, metadata, lab and university ranges are refused. The local ranges live in `docker/egress/blocked-local.conf`, outside git. Without that file the proxy does not start, and only known hosts work.
- The check and the connection use one DNS answer. A host firewall rule on the network is advised as a second layer.
- The consent text and the record of an answer name the host. The key is used for one run and is never stored or logged.
