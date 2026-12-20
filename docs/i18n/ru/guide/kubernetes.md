# Helm и Kubernetes

<!-- languages:begin -->
[English](../../../guide/kubernetes.md) · **Русский** · [中文](../../zh/guide/kubernetes.md) · [Español](../../es/guide/kubernetes.md)
<!-- languages:end -->
<!-- translation of docs/guide/kubernetes.md: f7e217a3f5f8 -->

Чарт `charts/mock-server` запускает mock-server в кластере Kubernetes: как заглушку для сервисов, против которых
тестирует команда, или как прокси перед настоящими. Эта страница описывает установку чарта, его настройку, подключение
файлов, хранилища и центра сертификации, а также доступ к серверу изнутри кластера и снаружи.

Нужны Kubernetes 1.30 или новее (`kubeVersion` в `Chart.yaml`) и Helm 3.8 или новее, для OCI-чартов.

```mermaid
flowchart TD
    accTitle: Что чарт создаёт в пространстве имён релиза
    S[Service mock-server, порт 1080] --> P[Поды Deployment mock-server]
    C[ConfigMap, смонтирован в /config] --> P
    V[PersistentVolumeClaim в /persistence, необязательный] --> P
    T[Secret с CA в /tls, необязательный] --> P
    B[PodDisruptionBudget] -.-> P
```

## Установка чарта

Чарт публикуется с каждым релизом, в версии релиза, как OCI-артефакт на quay.io. Он общедоступный, поэтому ни вход в
реестр, ни `helm repo add` не нужны:

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.3.0 \
  --namespace mock-server --create-namespace
```

Сервер запускается в пространстве имён `mock-server` со значениями по умолчанию из
[`values.yaml`](../../../../charts/mock-server/values.yaml) чарта и доступен по адресу
`mock-server.mock-server.svc.cluster.local:1080` из любого пространства имён, до которого дотягивается сеть. Дождитесь
его запуска и проверьте:

```sh
kubectl -n mock-server rollout status deployment mock-server
helm test -n mock-server mock-server
```

`helm test` создаёт ожидание через Service релиза, запрашивает его и завершается ошибкой, если ответ не пришёл. Логи
сервера; в их первых строках перечислены переменные окружения и командная строка, с которыми он запущен:

```sh
kubectl -n mock-server logs --tail=100 -l app.kubernetes.io/instance=mock-server
```

Чтобы удалить релиз:

```sh
helm uninstall -n mock-server mock-server
```

### Другие источники чарта

| Откуда | Команда |
| --- | --- |
| зеркало на ghcr.io (тот же дайджест и подпись) | `helm upgrade --install mock-server oci://ghcr.io/oxidestack/charts/mock-server --version 9.3.0` |
| пакет на [релизе GitHub](https://github.com/oxidestack/mock-server/releases), `mock-server-<version>.tgz`, с подписью и происхождением (provenance) | `helm upgrade --install mock-server ./mock-server-9.3.0.tgz` |
| клон этого репозитория | `helm upgrade --install mock-server charts/mock-server` |

`helm show chart oci://quay.io/oxidestack/charts/mock-server --version 9.3.0` показывает метаданные версии, а
[quay.io](https://quay.io/repository/oxidestack/charts/mock-server) перечисляет все версии. Чтобы держать копию в
частном реестре (Harbor, Artifactory, ECR, GAR, ACR):

```sh
helm pull oci://quay.io/oxidestack/charts/mock-server --version 9.3.0
helm push mock-server-9.3.0.tgz oci://<your registry>/<namespace>
```

HTTP-репозитория этого чарта нет.

### Проверка подписи чарта

Чарт подписывается через [cosign](https://docs.sigstore.dev/cosign/overview/) без ключей (keyless) рабочим процессом
релиза, как и образ ([Установка](installation.md)):

```sh
cosign verify quay.io/oxidestack/charts/mock-server:9.3.0 \
  --certificate-identity https://github.com/oxidestack/mock-server/.github/workflows/release.yml@refs/tags/v9.3.0 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

Выводится корректная подпись, а `cosign` завершается с кодом `0`.

## Настройка сервера

Значения задают через `--set` или в файле значений через `-f`. Чтобы сделать сервер прокси, который пересылает каждый
запрос без совпадения в песочницу платёжного провайдера:

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.3.0 \
  --namespace mock-server --set app.proxyRemoteHost=sandbox.example.com --set app.proxyRemotePort=443
```

| Значение | По умолчанию | Что делает |
| --- | --- | --- |
| `app.serverPort` | `1080` | порт сервера (`SERVER_PORT`) для HTTP, HTTPS, HTTP/2 и control plane |
| `app.logLevel` | `INFO` | `MOCKSERVER_LOG_LEVEL`: `TRACE`, `DEBUG`, `INFO`, `WARN`, `ERROR` или `OFF` |
| `app.proxyRemoteHost`, `app.proxyRemotePort` | нет | пересылать каждый запрос без совпадения на этот хост и порт |
| `app.extraEnv` | `[]` | дополнительные переменные окружения: любое свойство `mockserver.<name>` — это `MOCKSERVER_<NAME>` |
| `image.repository`, `image.tag`, `image.digest` | `quay.io/oxidestack/mock-server`, версия чарта, нет | образ; дайджест закрепляет его, и тогда `tag` игнорируется |
| `image.repositoryNameAndTag` | нет | целая ссылка на образ в одном значении |
| `imagePullSecrets` | `[]` | секреты для загрузки образа из частного реестра |
| `podLabels` | `{}` | дополнительные метки подов |
| `replicaCount` | `1` | число подов |
| `app.terminationGracePeriodSeconds` | `45` | секунды от удаления пода до `SIGKILL`: сон перед остановкой, затем `SIGTERM` и, при включённом сохранении, ожидание `stopDrainMillis`; держите больше их суммы |
| `app.preStopSleepSeconds` | `5` | под спит столько секунд перед `SIGTERM`, чтобы endpoints и балансировщики сначала перестали слать ему трафик; `0` — без сна |
| `service.type`, `service.port` | `ClusterIP`, `1080` | Service |

Сон перед остановкой — это собственное действие `sleep` у kubelet, поскольку в образе нет оболочки. Проба готовности
опрашивает `/mockserver/ready` каждую секунду с запуска пода (`failureThreshold: 20`); пока инициализаторы ожиданий не
загружены, она отвечает `503`. Если включено сохранение, по `SIGTERM` сервер до `stopDrainMillis` дожидается запросов в обработке и записывает файлы, прежде чем выйти; иначе выходит сразу ([Эксплуатация](operations.md)).
Все значения перечислены в README чарта, [`charts/mock-server/README.md`](../../../../charts/mock-server/README.md).

Для некоторых значений настраивать нечего, и на них чарт отвечает сообщением: `app.jvmOptions` принимается и
игнорируется, поскольку JVM нет, о чём говорят заметки установки; `image.snapshot: true` и `image.variant: graaljs`
отклоняются, так как нет образа-снапшота и движка JavaScript; `image.variant: http3` — тот же единственный образ,
который отдаёт HTTP/3, когда задано `mockserver.http3Port` и этот порт открыт как UDP в вашем Service. Файл значений,
написанный для чарта `mockserver/mockserver`, устанавливает и этот; раздел README о переходе с того чарта перечисляет
отличия ([Переход с MockServer](migrating.md)).

## Файлы конфигурации

Сервер читает `mockserver.properties`, инициализаторы ожиданий и сертификаты из `/config`. Чарт кладёт их туда из своих
значений или из ConfigMap, которым вы управляете сами.

### Из значений

При `app.config.enabled` чарт создаёт ConfigMap из текста файлов и направляет на него `MOCKSERVER_PROPERTY_FILE`. Файл
значений — наглядный способ их записать:

```yaml
app:
  config:
    enabled: true
    properties: |
      mockserver.initializationJsonPath=/config/initializerJson.json
      mockserver.enableCORSForAllResponses=true
    initializerJson: |
      [
        {
          "httpRequest": { "method": "GET", "path": "/inventory/42" },
          "httpResponse": { "body": "{\"sku\": \"42\", \"inStock\": 3}" }
        }
      ]
```

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.3.0 \
  --namespace mock-server -f values.yaml
```

При передаче через командную строку `--set` разбивает значения по запятым, что ломает JSON: используйте `--set-string`
и экранируйте каждую запятую (`\,`) либо файл значений. На подах записана контрольная сумма ConfigMap, поэтому
обновление, меняющее конфигурацию, перезапускает их.

| Значение | По умолчанию | Что делает |
| --- | --- | --- |
| `app.config.enabled` | `false` | создать ConfigMap из значений ниже |
| `app.config.properties` | `""` | текст `mockserver.properties` |
| `app.config.initializerJson` | `""` | текст `initializerJson.json` |
| `app.config.extraFiles` | `{}` | дополнительные файлы, `{<name>: <text>}`, каждый в `/config/<name>` |

### Из собственного ConfigMap

ConfigMap с именем `mockserver-config` в пространстве имён релиза, созданный вручную или вашим конвейером, монтируется в
`/config`, если он существует. Образ сам читает `/config/mockserver.properties`; для файла свойств с другим именем
задайте ещё и `app.mountConfigMap=true`.

| Значение | По умолчанию | Что делает |
| --- | --- | --- |
| `app.mountedConfigMapName` | `mockserver-config` | ConfigMap, монтируемый в `/config` |
| `app.propertiesFileName` | `mockserver.properties` | имя файла свойств в нём |
| `app.mountConfigMap` | `false` | направить `MOCKSERVER_PROPERTY_FILE` на `/config/<propertiesFileName>` |

[Конфигурация](configuration.md) перечисляет все свойства, а [Инициализация
ожиданий](initializing-expectations.md) — формат инициализатора.

## Плагины

Сервер загружает [плагины обратных вызовов](../../../callback-plugins.md), то есть модули WASM, из `/libs` и
`/extensions`. Два значения монтируют их только для чтения:

- `app.mountedLibsConfigMapName` называет ConfigMap с файлами `.wasm` (как `binaryData`), монтируемый в `/libs`; пустое
  значение, по умолчанию, не монтирует ничего.
- `extensions.volume` принимает любой источник тома (ConfigMap, Secret, PersistentVolumeClaim), монтируемый в
  `/extensions`:

```yaml
extensions:
  volume:
    configMap:
      name: mock-server-plugins
```

Сервер не загружает классы Java, поэтому чарт отклоняет `extensions.classes` и `extensions.scanning` с сообщением.

## Постоянное хранилище

Сервер держит ожидания в памяти, поэтому при перезапуске пода они пропадают. При включённом постоянном хранилище он
сохраняет их на том и загружает при запуске:

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.3.0 \
  --namespace mock-server --set app.persistence.enabled=true
```

Затем чарт создаёт PersistentVolumeClaim на 256 МиБ из StorageClass кластера по умолчанию (или использует
`app.persistence.existingClaimName`), монтирует его в `/persistence` и задаёт:

- `MOCKSERVER_PERSIST_EXPECTATIONS=true`
- `MOCKSERVER_PERSISTED_EXPECTATIONS_PATH=/persistence/persistedExpectations.json`
- `MOCKSERVER_INITIALIZATION_JSON_PATH=/persistence/persistedExpectations.json`

Это значения по умолчанию: свойство в `mockserver.properties` приоритетнее их ([Конфигурация](configuration.md)),
поэтому задайте свойства там, если нужны другие пути или чтобы ничего не загружать при запуске.

| Значение | По умолчанию | Что делает |
| --- | --- | --- |
| `app.persistence.enabled` | `false` | включить постоянное хранилище |
| `app.persistence.existingClaimName` | `""` | собственный claim (GitOps, Terraform); пусто: чарт создаёт его |
| `app.persistence.storageClass` | `""` | StorageClass создаваемого claim; пусто: по умолчанию в кластере |
| `app.persistence.accessModes` | `[ReadWriteOnce]` | режимы доступа создаваемого claim |
| `app.persistence.size` | `256Mi` | размер создаваемого claim |
| `app.persistence.mountPath` | `/persistence` | куда монтируется том |
| `app.persistence.annotations` | `{}` | аннотации создаваемого claim |

Deployment запускает новый под до остановки старого; при claim с `ReadWriteOnce` задайте
`strategy: {type: Recreate}`, чтобы новый под смог смонтировать его.

### Права на запись

Под работает от пользователя образа, `65532`, с `fsGroup: 65532`, поэтому том принадлежит группе и доступен для записи.
Задайте `podSecurityContext` под нужды вашего хранилища (`fsGroup`, `fsGroupChangePolicy`, `runAsGroup`,
`seccompProfile`); заданное объединяется со значениями по умолчанию. Кроме того, у пода корневая файловая система только
для чтения, нет capabilities, а профиль seccomp — по умолчанию в среде выполнения.

### Несколько реплик с общими ожиданиями

`clustering.enabled` объединяет реплики в один кластер, который находит своих участников через headless Service и
отдаёт одни и те же ожидания; кластеризовать можно любой образ. При постоянном хранилище дайте им claim `ReadWriteMany`
на общей файловой системе (NFS, [AWS EFS](https://aws.amazon.com/efs/),
[Azure Files](https://learn.microsoft.com/azure/storage/files/)):

```yaml
replicaCount: 3
clustering:
  enabled: true
app:
  persistence:
    enabled: true
    accessModes: [ReadWriteMany]
    storageClass: efs-sc
```

[Сохранение ожиданий](persisting-expectations.md) объясняет, как работает кластеризация.

## Один CA для всех реплик

Чтобы читать HTTPS в роли прокси, сервер подписывает сертификаты центром сертификации. `app.tls` даёт каждой реплике
один и тот же, поэтому клиент, доверяющий ему, доверяет всем репликам: сертификат и ключ CA, а при желании и
собственный сертификат сервера, как значения PEM (`--set-file`) либо Secret, созданный вами
(`app.tls.existingSecretName`). Они монтируются только для чтения в `/tls`, и сервер больше не создаёт собственный CA.

```sh
helm upgrade --install mock-server oci://quay.io/oxidestack/charts/mock-server --version 9.3.0 \
  --namespace mock-server --set app.tls.enabled=true \
  --set-file app.tls.certificateAuthorityCertificate=ca.pem \
  --set-file app.tls.certificateAuthorityPrivateKey=ca-key.pem
```

`app.dynamicCertificateDir.enabled` даёт CA, который создаёт сервер, и его сертификатам каталог с правом записи, так
как корневая файловая система только для чтения. Сами сертификаты описаны в разделе [TLS](tls.md).

## Безопасность и доступность

| Значение | По умолчанию | Что делает |
| --- | --- | --- |
| `networkPolicy` | выкл. | допускает только названные вами узлы и может ограничивать исходящий трафик; по умолчанию выключена, потому что сервер пересылает туда, куда указывают его ожидания |
| `podDisruptionBudget` | вкл., `maxUnavailable: 1` | ограничивает добровольные прерывания |
| `serviceMonitor` | выкл. | ServiceMonitor для оператора Prometheus ([Наблюдаемость](observability.md)) |
| `strategy` | плавное обновление | стратегия обновления Deployment |
| `topologySpreadConstraints` | нет | как поды распределяются по узлам и зонам |
| `nameOverride`, `fullnameOverride` | нет | имена объектов чарта |

Admission webhook, который внедрял бы прокси-сайдкар в другие поды, в чарт не входит: `sidecar.enabled` и
`webhook.enabled` отклоняются, так как его образ пока не опубликован. Его исходный код — `k8s-webhook/`, сборка —
`make webhook-image`; как запустить сервер рядом с приложением без него, показано в разделе
[Прозрачный прокси](transparent-proxy.md).

## Доступ к серверу

### Внутри кластера

Сервер доступен по адресу `<release>.<namespace>.svc.cluster.local`, здесь
`mock-server.mock-server.svc.cluster.local:1080` ([DNS для Services](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/)).
Заметки установки выводят адрес и команду `curl` для него.

### С вашей машины, через проброс порта

Работает с любым кластером, локальным или удалённым (AKS, EKS, GKE):

```sh
kubectl -n mock-server port-forward svc/mock-server 1080:1080
```

После этого сервер доступен по адресу `http://localhost:1080`, а `curl -X PUT http://localhost:1080/mockserver/status`
отвечает его портами.

### Через node port

В локальном кластере (minikube, microk8s) установите с `--set service.type=NodePort`, затем:

```sh
NODE_PORT=$(kubectl -n mock-server get service mock-server -o jsonpath='{.spec.ports[0].nodePort}')
NODE_IP=$(kubectl get nodes -o jsonpath='{.items[0].status.addresses[0].address}')
echo "http://$NODE_IP:$NODE_PORT"
```

### Через балансировщик нагрузки

Кластер Docker Desktop отдаёт Services типа `LoadBalancer` на `localhost`, а адрес его узла с хоста недоступен.
Установите с `--set service.type=LoadBalancer --set service.port=1080`; сервер доступен по адресу
`http://localhost:1080`. В облачном кластере адрес балансировщика нагрузки:

```sh
kubectl -n mock-server get service mock-server -o jsonpath='{.status.loadBalancer.ingress[0].hostname}'
```
