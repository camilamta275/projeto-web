# Diagnóstico do backend no Render

Comandos para descobrir por que o backend (`fiscalize-backend.onrender.com`) não responde.

> **Atenção:** rode tudo no **Terminal.app**, fora do Claude Code (o sandbox dele bloqueia `dig`, `curl` e o domínio do Render).
> **Nunca** escreva a chave neste arquivo, no chat nem em commits. Ela é a chave do admin: use só para consultar (leitura).

## Início rápido (copiar e colar)

### Caminho mínimo (não precisa da chave da Render)

1. Rode o **Q4** (testar login). Se der `200`, o backend está certo: o problema é `NEXT_PUBLIC_API_URL` ou CORS na Vercel.
2. Se der `401`: rode o **Q5** (conferir o Start Command no dashboard).
3. Faça o deploy pelo dashboard (**Q6**, Manual Deploy).
4. Rode o **Q4** de novo. O esperado é `200`.

Só use o Q1 e o Q3 se precisar da API da Render (descobrir a URL real, deploy por comando). O Q7 (opção B) só serve se o seed pelo deploy não funcionar. O Q8 só vale se você usou a chave ou o `DATABASE_URL`.

### Q1. Guardar a chave da Render
```bash
read -s RENDER_API_KEY && export RENDER_API_KEY
echo ${#RENDER_API_KEY}
```
Cole a chave, aperte Enter. O `echo` deve mostrar um número maior que 0.

### Q2. Ver se o backend responde
```bash
curl -sS -o /dev/null -w "HTTP %{http_code}\n" -m 90 https://fiscalize-backend.onrender.com/health
```
Se demorar cerca de 50s, o serviço estava dormindo (plano gratuito). Rode de novo.

### Q3. Achar o ID e a URL real do serviço
```bash
curl -sS -H "Authorization: Bearer $RENDER_API_KEY" \
  "https://api.render.com/v1/services?limit=20" \
  | python3 -c 'import sys,json; [print(s["service"]["id"], s["service"]["name"], "suspended="+s["service"]["suspended"], s["service"].get("serviceDetails",{}).get("url")) for s in json.load(sys.stdin)]'
```
Anote o `srv-...` e a URL. Se a URL for diferente, corrija `NEXT_PUBLIC_API_URL` na Vercel.

### Q4. Testar o login do gestor
```bash
curl -sS -m 90 -w "\n[%{http_code}]\n" -X POST https://fiscalize-backend.onrender.com/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"gestor@fiscalize.gov.br","senha":"Gestor@123456","deviceId":"debug-curl-1","deviceName":"curl"}'
```
- `400` "Identificador do dispositivo obrigatório": faltou o campo `deviceId` no corpo. O backend atual exige esse campo (MFA por OTP, RNF-SEC-04).
- `200` com `"mfaRequired":true`: usuário e senha estão certos (o seed rodou), mas o dispositivo é novo e o backend enviou um código OTP por e-mail para o endereço do usuário. Os e-mails `@fiscalize.gov.br` do seed não existem, então esse código nunca chega.
- `200` com `token`: o dispositivo já é confiável e o login completou.
- Depois de rodar o seed atualizado, troque `"deviceId":"debug-curl-1"` por `"deviceId":"fiscalize-demo-device"`: os usuários de demonstração devem retornar `200` com `token` (dispositivo confiável gravado pelo seed).
- `401`: backend no ar, mas o usuário não existe. Faça o seed (Q7).
- `403`: o usuário existe, mas está inativo.
- Sem resposta: serviço dormindo ou URL errada.

### Q5. Conferir a configuração no dashboard do Render
Em **Settings** do serviço:
- **Root Directory:** `backend` (se o repo conectado for o monorepo).
- **Build Command:** `npm install && npm run build`
- **Start Command:** `npm run migrate:deploy && npm run seed && npm start`
- **Variáveis:** `DATABASE_URL`, `JWT_SECRET`, `NODE_ENV=production` e `ALLOWED_ORIGINS=https://projeto-web-one-theta.vercel.app`.

Se o Start Command não tiver `npm run seed`, esse é o provável problema.

#### Q5 pela API (sem acesso ao dashboard)

Precisa da chave (Q1) e do `srv-XXXX` (Q3). Estes comandos não foram testados pelo Claude (o sandbox bloqueia a API da Render): confira a saída de cada um.

Ver a configuração atual:
```bash
curl -sS -H "Authorization: Bearer $RENDER_API_KEY" https://api.render.com/v1/services/srv-XXXX \
  | python3 -c 'import sys,json; s=json.load(sys.stdin); d=s.get("serviceDetails",{}); e=d.get("envSpecificDetails",{}); print("rootDir:", repr(s.get("rootDir"))); print("build:", e.get("buildCommand")); print("start:", e.get("startCommand")); print("url:", d.get("url"))'
```

Ver só os nomes das variáveis (sem mostrar valores). Procure `DATABASE_URL`, `JWT_SECRET`, `NODE_ENV` e `ALLOWED_ORIGINS`:
```bash
curl -sS -H "Authorization: Bearer $RENDER_API_KEY" https://api.render.com/v1/services/srv-XXXX/env-vars \
  | python3 -c 'import sys,json; [print(v["envVar"]["key"]) for v in json.load(sys.stdin)]'
```

Corrigir Root Directory, Build e Start Command. Se o repo conectado for o standalone do backend, troque `"rootDir":"backend"` por `"rootDir":""`:
```bash
curl -sS -X PATCH -H "Authorization: Bearer $RENDER_API_KEY" -H "Content-Type: application/json" \
  -d '{"rootDir":"backend","serviceDetails":{"envSpecificDetails":{"buildCommand":"npm install && npm run build","startCommand":"npm run migrate:deploy && npm run seed && npm start"}}}' \
  https://api.render.com/v1/services/srv-XXXX | head -c 300
```
Rode o "Ver a configuração atual" de novo para confirmar.

Definir ou corrigir variáveis. Use uma chamada por variável. **Não** use `PUT` na lista inteira (`/env-vars`): ele apaga as variáveis que você não enviar.
```bash
curl -sS -X PUT -H "Authorization: Bearer $RENDER_API_KEY" -H "Content-Type: application/json" \
  -d '{"value":"https://projeto-web-one-theta.vercel.app"}' \
  https://api.render.com/v1/services/srv-XXXX/env-vars/ALLOWED_ORIGINS | head -c 200

curl -sS -X PUT -H "Authorization: Bearer $RENDER_API_KEY" -H "Content-Type: application/json" \
  -d '{"value":"production"}' \
  https://api.render.com/v1/services/srv-XXXX/env-vars/NODE_ENV | head -c 200
```
Para `JWT_SECRET` e `DATABASE_URL`, só crie se estiverem faltando e não cole os valores no chat. A URL do banco pode ser listada com `GET /v1/postgres`.

Alterar comando ou variáveis pode disparar um deploy sozinho. Veja o status (Q6) antes de disparar outro, e termine com o Q4.

### Q6. Refazer o deploy
Pelo dashboard: **Manual Deploy**, depois **Deploy latest commit**.

Ou pela API (troque `srv-XXXX`):
```bash
curl -sS -X POST -H "Authorization: Bearer $RENDER_API_KEY" -H "Content-Type: application/json" \
  -d '{"clearCache":"do_not_clear"}' \
  https://api.render.com/v1/services/srv-XXXX/deploys
```

Acompanhe até o status ser `live`:
```bash
curl -sS -H "Authorization: Bearer $RENDER_API_KEY" \
  "https://api.render.com/v1/services/srv-XXXX/deploys?limit=1" \
  | python3 -c 'import sys,json; [print(d["deploy"]["id"], d["deploy"]["status"]) for d in json.load(sys.stdin)]'
```

### Q7. Refazer o seed
O seed é idempotente: confere o e-mail antes de criar, então pode rodar várias vezes.

**Opção A:** com `npm run seed` no Start Command (Q5), o seed roda a cada deploy.

**Opção B:** do seu Mac contra o banco do Render. Copie a *External Database URL* do Postgres no dashboard e rode:
```bash
cd backend
npm install
read -s DATABASE_URL && export DATABASE_URL
npm run migrate:deploy
npm run seed
unset DATABASE_URL
```
Se der erro de SSL, termine a URL com `?sslmode=require`.

Se o seed falhar com `ts-node` não encontrado, mova `ts-node` e `typescript` para `dependencies` no `backend/package.json`, ou use a Opção B.

### Q8. Confirmar e limpar
Repita o Q4 (esperado: `200`). Depois:
```bash
unset RENDER_API_KEY
unset DATABASE_URL
```

---

## 0. Erro observado

No emulador Android, o login mostra:

```
Falha de rede (Error: fetch failed: java.net.UnknownHostException:
Unable to resolve host "fiscalize-backend.onrender.com")
```

`UnknownHostException` significa que o nome do host não resolve (DNS). Pode ser URL errada, serviço apagado ou DNS do emulador. Não é um erro de código do backend.

## 1. Guardar a chave na sessão (não aparece na tela)

```bash
read -s RENDER_API_KEY && export RENDER_API_KEY
```

Cole a chave do admin (Cmd+V), nada aparece, aperte Enter. Conferir sem mostrar:

```bash
echo ${#RENDER_API_KEY}
```

Se der um número maior que 0, está certo. Vale só para essa janela do terminal.

### 1.1 Conferir qual chave está em uso

Se o `echo` acima deu um número sem você ter colado nada, a variável já vem do seu ambiente (geralmente do `~/.zshrc`) e pode ser outra chave, não a do admin.

Ver em quais arquivos ela é definida (só lista os nomes dos arquivos, sem mostrar a chave):

```bash
grep -l RENDER_API_KEY ~/.zshrc ~/.zprofile ~/.zshenv ~/.bashrc 2>/dev/null
```

Ver a linha onde ela é definida (**mostra a chave inteira**, não cole a saída no chat):

```bash
grep -n RENDER_API_KEY ~/.zshrc
```

Ver só o início e o fim da chave em uso, para comparar com a do admin (chaves da Render costumam começar com `rnd_`):

```bash
echo "${RENDER_API_KEY:0:4}...${RENDER_API_KEY: -4}"
```

Ver de quem é a chave, perguntando à Render (não mostra a chave):

```bash
curl -sS -H "Authorization: Bearer $RENDER_API_KEY" https://api.render.com/v1/owners \
  | python3 -c 'import sys,json; [print(o["owner"]["id"], o["owner"]["name"], o["owner"]["email"]) for o in json.load(sys.stdin)]'
```

Se mostrar o workspace do Fiscalize, é a chave certa. Se mostrar outro workspace ou der `unauthorized`, é outra chave.

Para usar a chave do admin só nesta sessão, sem mexer no `~/.zshrc`:

```bash
unset RENDER_API_KEY
echo ${#RENDER_API_KEY}   # deve mostrar 0
read -s RENDER_API_KEY && export RENDER_API_KEY
echo ${#RENDER_API_KEY}   # deve mostrar um número maior que 0
```

Se preferir trocar de vez, edite a linha `export RENDER_API_KEY=...` no `~/.zshrc`. Se o valor antigo for seu e usado em outro lugar, comente a linha com `#` em vez de apagar.

## 2. O host resolve no seu Mac?

```bash
dig +short fiscalize-backend.onrender.com
curl -sS -o /dev/null -w "HTTP %{http_code}\n" -m 15 https://fiscalize-backend.onrender.com/
```

- Sem resposta no `dig` e "Could not resolve host" no `curl`: URL errada ou serviço apagado. Vá para o passo 3.
- Respondeu (IP e código HTTP): o backend existe. Se o emulador falha, o problema é o DNS dele (passo 6).

## 3. Listar os serviços e ver a URL real

```bash
curl -sS -H "Authorization: Bearer $RENDER_API_KEY" \
  "https://api.render.com/v1/services?limit=20" \
  | python3 -c 'import sys,json; [print(s["service"]["id"], s["service"]["name"], "suspended="+s["service"]["suspended"], s["service"].get("serviceDetails",{}).get("url")) for s in json.load(sys.stdin)]'
```

Anote o `id` (começa com `srv-`) e a URL.

- URL diferente de `fiscalize-backend.onrender.com` (ex.: `fiscalize-backend-x1y2.onrender.com`): corrija a URL no app mobile.
- `suspended=suspended`: serviço suspenso, reative no dashboard.
- Serviço não aparece: foi apagado ou está em outro workspace.

Se a resposta for um erro de autenticação (`unauthorized`), a chave está errada ou foi revogada.

## 4. Últimos deploys (troque `srv-XXXX`)

```bash
curl -sS -H "Authorization: Bearer $RENDER_API_KEY" \
  "https://api.render.com/v1/services/srv-XXXX/deploys?limit=5" \
  | python3 -c 'import sys,json; [print(d["deploy"]["id"], d["deploy"]["status"], d["deploy"]["createdAt"]) for d in json.load(sys.stdin)]'
```

Procure por `build_failed`, `update_failed` ou `deactivated`. O último deve estar `live`.

## 5. Logs do serviço

Pegue o `OWNER_ID` (começa com `tea-` ou `usr-`):

```bash
curl -sS -H "Authorization: Bearer $RENDER_API_KEY" https://api.render.com/v1/owners
```

Depois os logs (troque `OWNER_ID` e `srv-XXXX`):

```bash
curl -sS -H "Authorization: Bearer $RENDER_API_KEY" \
  "https://api.render.com/v1/logs?ownerId=OWNER_ID&resource=srv-XXXX&limit=50&direction=backward"
```

Confirme também que a API responde (use a URL do passo 3):

```bash
curl -sS -o /dev/null -w "HTTP %{http_code}\n" https://URL-DO-PASSO-3/
```

502/503 depois de um tempo parado é normal no plano gratuito: o serviço dorme e leva cerca de 50 segundos para acordar.

## 6. Se o host resolve no Mac mas não no emulador

Onde o app define a URL da API:

```bash
grep -rn "onrender.com" mobile --include=*.ts --include=*.tsx --include=*.js --include=*.json -l --exclude-dir=node_modules
```

Teste o DNS do emulador:

```bash
adb shell ping -c 1 8.8.8.8
adb shell ping -c 1 fiscalize-backend.onrender.com
```

- O primeiro funciona e o segundo não: reinicie o emulador com DNS próprio:
  `emulator -avd Medium_Phone -dns-server 8.8.8.8 -no-snapshot-load`
- Os dois falham: o emulador está sem internet (VPN ativa é causa comum).

## 7. Testar o login do gestor direto na API

```bash
curl -sS -m 90 -w "\n[%{http_code}]\n" -X POST https://fiscalize-backend.onrender.com/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"gestor@fiscalize.gov.br","senha":"Gestor@123456","deviceId":"debug-curl-1","deviceName":"curl"}'
```

- `200`: backend e seed estão certos. Se o login falha na Vercel, confira `NEXT_PUBLIC_API_URL` e `ALLOWED_ORIGINS` (passo 8.1).
- `401`: backend no ar, mas o usuário não existe. Faça o seed (passo 9).
- `403` "Usuário inativo": o usuário existe com `status` diferente de `Ativo`.
- Sem resposta ou timeout: serviço dormindo (tente de novo) ou URL errada (passo 3).

Teste de CORS (deve aparecer `access-control-allow-origin` com a URL da Vercel):

```bash
curl -sS -i -m 90 -X OPTIONS https://fiscalize-backend.onrender.com/auth/login \
  -H 'Origin: https://projeto-web-one-theta.vercel.app' \
  -H 'Access-Control-Request-Method: POST' | grep -i -E "^HTTP|access-control"
```

## 8. Refazer o deploy

### 8.1 Conferir a configuração (dashboard do Render, Settings)

| Campo | Valor |
|---|---|
| Root Directory | `backend` (se o repo conectado for o monorepo; vazio se for o repo standalone do backend) |
| Build Command | `npm install && npm run build` |
| Start Command | `npm run migrate:deploy && npm run seed && npm start` |

Variáveis de ambiente obrigatórias: `DATABASE_URL`, `JWT_SECRET`, `NODE_ENV=production` e `ALLOWED_ORIGINS=https://projeto-web-one-theta.vercel.app`. Sem `ALLOWED_ORIGINS` o servidor nem sobe.

O Start Command com `npm run seed` equivale ao `railway.toml`. Sem ele, o Render nunca popula o banco.

Na Vercel (Settings, Environment Variables), `NEXT_PUBLIC_API_URL` deve ser a URL real do passo 3. Depois de mudar, faça **Redeploy**, porque variáveis `NEXT_PUBLIC_` são embutidas no build.

### 8.2 Disparar o deploy

Pelo dashboard: **Manual Deploy**, depois **Deploy latest commit** (ou **Clear build cache & deploy**).

Pela API (troque `srv-XXXX`):

```bash
curl -sS -X POST -H "Authorization: Bearer $RENDER_API_KEY" -H "Content-Type: application/json" \
  -d '{"clearCache":"do_not_clear"}' \
  https://api.render.com/v1/services/srv-XXXX/deploys
```

Para limpar o cache de build, troque por `"clearCache":"clear"`.

### 8.3 Acompanhar até ficar `live` (troque `srv-XXXX`)

```bash
curl -sS -H "Authorization: Bearer $RENDER_API_KEY" \
  "https://api.render.com/v1/services/srv-XXXX/deploys?limit=1" \
  | python3 -c 'import sys,json; [print(d["deploy"]["id"], d["deploy"]["status"], d["deploy"]["createdAt"]) for d in json.load(sys.stdin)]'
```

Status: `build_in_progress`, `update_in_progress`, `live` (ok), `build_failed` ou `update_failed` (veja os logs, passo 5).

## 9. Refazer o seed

O seed é idempotente: confere o e-mail antes de criar, então pode rodar várias vezes sem duplicar.

Linhas esperadas nos logs (passo 5):

```
✓ Gestor de teste criado: gestor@fiscalize.gov.br      (ou "já existe")
✓ 5 gestores por órgão verificados
```

### 9.1 Opção A: pelo Start Command (mais simples)

Deixe `npm run migrate:deploy && npm run seed && npm start` (passo 8.1) e faça um novo deploy (passo 8.2). O seed roda a cada deploy.

### 9.2 Opção B: do seu Mac contra o banco do Render

1. No dashboard do Postgres do Render, copie a **External Database URL**.
2. Rode no Terminal.app, na raiz do projeto:

```bash
cd backend
npm install
read -s DATABASE_URL && export DATABASE_URL
```

Cole a URL (nada aparece), aperte Enter. Depois:

```bash
echo ${#DATABASE_URL}
npm run migrate:deploy
npm run seed
unset DATABASE_URL
```

Se der erro de SSL, termine a URL com `?sslmode=require`. A URL do banco contém senha: não cole no chat nem em commits.

### 9.3 Opção C: Shell do Render

Aba **Shell** do serviço (indisponível no plano gratuito):

```bash
npm run seed
```

### 9.4 Se o seed falhar com `ts-node` não encontrado

O script usa `npx ts-node`, mas `ts-node` não está declarado no `backend/package.json`: só vem como dependência indireta do `ts-node-dev` (devDependency). Se o Render instalar só dependências de produção, o seed falha. Soluções: mover `ts-node` e `typescript` para `dependencies`, ou usar a Opção B.

### 9.5 Confirmar

Repita o teste do passo 7 (esperado: `200`).

## 10. Limpar depois de usar

```bash
unset RENDER_API_KEY
unset DATABASE_URL
```
