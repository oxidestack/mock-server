// @ts-check
import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'
import starlightLinksValidator from 'starlight-links-validator'
import { LOCALES, t } from './locales.mjs'
import { satteri } from '@astrojs/markdown-satteri'
import { diagrams } from './scripts/diagrams.mjs'

// A project page of the organisation's GitHub Pages: `oxidestack.github.io` is shared by every project of the
// organisation, so this site lives under `/mock-server/`, and every internal link carries that base. The staging
// script writes the links with it (scripts/stage.mjs, BASE), and the validator below fails a link without it.
export default defineConfig({
  site: 'https://oxidestack.github.io',
  base: process.env.SITE_BASE || '/mock-server',
  trailingSlash: 'always',
  // A ```mermaid block of a page is drawn as an inline SVG at build time (scripts/diagrams.mjs, WRITING.md "Diagrams").
  // Starlight adds its own plugins (asides, heading links) to this processor.
  markdown: { processor: satteri({ mdastPlugins: [diagrams] }) },
  integrations: [
    starlight({
      title: 'mock-server',
      // The project's mark, beside the title, and as the favicon (public/favicon.svg): copies of oxidestack/artwork's
      // projects/mock-server/mark.svg (site/README.md).
      logo: { src: './src/assets/mock-server-mark.svg', alt: '' },
      favicon: '/favicon.svg',
      description: 'A drop-in for MockServer, written in Rust: the same API, the same clients, one static binary and no JVM.',
      customCss: ['./src/styles/diagrams.css'],
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/oxidestack/mock-server' }],
      // Each staged page sets its own editUrl to its source file: the default would point at the staged copy,
      // which the next build deletes.
      editLink: { baseUrl: 'https://github.com/oxidestack/mock-server/edit/main/' },
      // English at the root, every other language under its directory (locales.mjs, site/README.md "Languages").
      defaultLocale: 'root',
      locales: LOCALES,
      // The groups and their pages in site/upstream-pages.md's order (site/WRITING.md, "Where a page lives").
      sidebar: [
        {
          ...t('Getting started', 'Начало работы', '入门', 'Primeros pasos'),
          items: [
            { ...t('Introduction', 'Введение', '简介', 'Introducción'), slug: 'index' },
            { ...t('Compared with MockServer', 'Сравнение с MockServer', '与 MockServer 对比', 'Comparación con MockServer'), slug: 'comparison' },
            { ...t('Getting started', 'Первые шаги', '快速上手', 'Empezar'), slug: 'getting-started' },
            { ...t('Running the server', 'Запуск сервера', '运行服务器', 'Ejecutar el servidor'), slug: 'running' },
            { ...t('Clients', 'Клиенты', '客户端', 'Clientes'), slug: 'clients' },
            { ...t('Client compatibility', 'Совместимость клиентов', '客户端兼容性', 'Compatibilidad de clientes'), slug: 'client-compatibility' },
            { ...t('Testcontainers', 'Testcontainers', 'Testcontainers', 'Testcontainers'), slug: 'testcontainers' },
            { ...t('Dashboard', 'Панель управления', '控制台', 'Panel'), slug: 'dashboard' },
            { ...t('IDE extensions', 'Расширения для IDE', 'IDE 扩展', 'Extensiones de IDE'), slug: 'ide-extensions' },
            { ...t('Examples', 'Примеры', '示例', 'Ejemplos'), slug: 'examples' },
            { ...t('Upgrading', 'Обновление', '升级', 'Actualización'), slug: 'upgrading' },
            { ...t('Moving from MockServer', 'Переход с MockServer', '从 MockServer 迁移', 'Migrar desde MockServer'), slug: 'migrating' },
          ],
        },
        {
          ...t('Creating mocks', 'Создание моков', '创建模拟', 'Crear mocks'),
          items: [
            { ...t('Creating expectations', 'Создание ожиданий', '创建期望', 'Crear expectativas'), slug: 'creating-expectations' },
            { ...t('Request matchers', 'Сопоставление запросов', '请求匹配器', 'Comparadores de solicitudes'), slug: 'request-matchers' },
            { ...t('Matching the request body', 'Сопоставление тела запроса', '匹配请求体', 'Comparar el cuerpo de la solicitud'), slug: 'body-matchers' },
            { ...t('Responses', 'Ответы', '响应', 'Respuestas'), slug: 'response-actions' },
            { ...t('Forwarding requests', 'Перенаправление запросов', '转发请求', 'Reenviar solicitudes'), slug: 'forward-actions' },
            { ...t('Callbacks', 'Обратные вызовы', '回调', 'Callbacks'), slug: 'callbacks' },
            { ...t('Errors and broken connections', 'Ошибки и разрывы соединения', '错误与断开连接', 'Errores y conexiones rotas'), slug: 'error-actions' },
            { ...t('Stateful scenarios', 'Сценарии с состоянием', '有状态场景', 'Escenarios con estado'), slug: 'stateful-scenarios' },
            { ...t('Response templates', 'Шаблоны ответов', '响应模板', 'Plantillas de respuesta'), slug: 'response-templates' },
            { ...t('Before and after actions', 'Действия до и после', '前置与后置动作', 'Acciones antes y después'), slug: 'before-and-after-actions' },
            { ...t('OpenAPI and WSDL', 'OpenAPI и WSDL', 'OpenAPI 与 WSDL', 'OpenAPI y WSDL'), slug: 'openapi' },
            { ...t('Importing expectations', 'Импорт ожиданий', '导入期望', 'Importar expectativas'), slug: 'importing-expectations' },
            { ...t('Initializing expectations', 'Начальные ожидания', '初始化期望', 'Inicializar expectativas'), slug: 'initializing-expectations' },
            { ...t('LLM response mocking', 'Моки ответов LLM', 'LLM 响应模拟', 'Simular respuestas de LLM'), slug: 'llm-response-mocking' },
          ],
        },
        {
          ...t('Data and state', 'Данные и состояние', '数据与状态', 'Datos y estado'),
          items: [
            { ...t('Persisting expectations', 'Сохранение ожиданий', '持久化期望', 'Persistir expectativas'), slug: 'persisting-expectations' },
            { ...t('CRUD data store', 'Хранилище CRUD', 'CRUD 数据存储', 'Almacén de datos CRUD'), slug: 'crud-data-store' },
            { ...t('File storage', 'Файловое хранилище', '文件存储', 'Almacenamiento de archivos'), slug: 'file-storage' },
            { ...t('Clearing and resetting', 'Очистка и сброс', '清除与重置', 'Limpiar y restablecer'), slug: 'clearing-and-resetting' },
            { ...t('Clock control', 'Управление часами', '时钟控制', 'Control del reloj'), slug: 'clock-control' },
          ],
        },
        {
          ...t('Verifying and testing', 'Проверка и тестирование', '验证与测试', 'Verificación y pruebas'),
          items: [
            { ...t('Verification', 'Проверка запросов', '验证', 'Verificación'), slug: 'verification' },
            { ...t('Troubleshooting matching', 'Отладка сопоставления', '匹配故障排除', 'Diagnosticar coincidencias'), slug: 'troubleshooting-matching' },
            { ...t('Running tests in parallel', 'Параллельные тесты', '并行运行测试', 'Pruebas en paralelo'), slug: 'running-tests-in-parallel' },
            { ...t('Pact', 'Pact', 'Pact', 'Pact'), slug: 'pact' },
            { ...t('Contract testing', 'Контрактное тестирование', '契约测试', 'Pruebas de contrato'), slug: 'contract-testing' },
            { ...t('Drift detection', 'Обнаружение расхождений', '漂移检测', 'Detección de desviaciones'), slug: 'drift-detection' },
            { ...t('Interactive breakpoints', 'Интерактивные точки останова', '交互式断点', 'Puntos de interrupción interactivos'), slug: 'interactive-breakpoints' },
          ],
        },
        {
          ...t('Protocols', 'Протоколы', '协议', 'Protocolos'),
          items: [
            { ...t('gRPC', 'gRPC', 'gRPC', 'gRPC'), slug: 'grpc' },
            { ...t('AsyncAPI', 'AsyncAPI', 'AsyncAPI', 'AsyncAPI'), slug: 'asyncapi' },
            { ...t('HTTP/3', 'HTTP/3', 'HTTP/3', 'HTTP/3'), slug: 'http3' },
            { ...t('GraphQL', 'GraphQL', 'GraphQL', 'GraphQL'), slug: 'graphql' },
            { ...t('DNS', 'DNS', 'DNS', 'DNS'), slug: 'dns' },
            { ...t('OIDC provider', 'Провайдер OIDC', 'OIDC 提供方', 'Proveedor OIDC'), slug: 'oidc-provider' },
            { ...t('OAuth2', 'OAuth2', 'OAuth2', 'OAuth2'), slug: 'oauth2' },
            { ...t('SAML', 'SAML', 'SAML', 'SAML'), slug: 'saml' },
            { ...t('SCIM', 'SCIM', 'SCIM', 'SCIM'), slug: 'scim' },
            { ...t('WASM rules', 'Правила WASM', 'WASM 规则', 'Reglas WASM'), slug: 'wasm-rules' },
            { ...t('Extensions', 'Расширения', '扩展', 'Extensiones'), slug: 'extensions' },
          ],
        },
        {
          ...t('AI and MCP', 'ИИ и MCP', 'AI 与 MCP', 'IA y MCP'),
          items: [
            { ...t('Overview', 'Обзор', '概述', 'Visión general'), slug: 'ai-overview' },
            { ...t('MCP setup', 'Настройка MCP', 'MCP 设置', 'Configurar MCP'), slug: 'mcp-setup' },
            { ...t('MCP tools', 'Инструменты MCP', 'MCP 工具', 'Herramientas MCP'), slug: 'mcp-tools' },
            { ...t('Debugging with AI', 'Отладка с ИИ', '用 AI 调试', 'Depurar con IA'), slug: 'ai-debugging' },
            { ...t('Contract verification with AI', 'Проверка контрактов с ИИ', '用 AI 验证契约', 'Verificar contratos con IA'), slug: 'ai-verification' },
            { ...t('OpenAPI for AI', 'OpenAPI для ИИ', '面向 AI 的 OpenAPI', 'OpenAPI para IA'), slug: 'ai-openapi' },
            { ...t('MCP and A2A mocking', 'Моки MCP и A2A', 'MCP 与 A2A 模拟', 'Simular MCP y A2A'), slug: 'ai-protocol-mocking' },
            { ...t('Inspecting agent traffic', 'Трафик агентов', '检查智能体流量', 'Inspeccionar tráfico de agentes'), slug: 'ai-traffic-inspection' },
            { ...t('Agent optimisation', 'Оптимизация агентов', '智能体优化', 'Optimización de agentes'), slug: 'ai-optimisation' },
          ],
        },
        {
          ...t('Chaos testing', 'Хаос-тестирование', '混沌测试', 'Pruebas de caos'),
          items: [
            { ...t('Chaos testing', 'Хаос-тестирование', '混沌测试', 'Pruebas de caos'), slug: 'chaos-testing' },
            { ...t('Chaos proxy in Kubernetes', 'Хаос-прокси в Kubernetes', 'Kubernetes 中的混沌代理', 'Proxy de caos en Kubernetes'), slug: 'chaos-kubernetes' },
            { ...t('Transparent proxy', 'Прозрачный прокси', '透明代理', 'Proxy transparente'), slug: 'transparent-proxy' },
            { ...t('Transparent interception', 'Прозрачный перехват', '透明拦截', 'Interceptación transparente'), slug: 'transparent-interception' },
            { ...t('Chaos orchestrators', 'Оркестраторы хаоса', '混沌编排器', 'Orquestadores de caos'), slug: 'chaos-orchestrators' },
          ],
        },
        {
          ...t('Performance testing', 'Нагрузочное тестирование', '性能测试', 'Pruebas de carga'),
          items: [
            { ...t('Load injection', 'Генерация нагрузки', '负载注入', 'Inyección de carga'), slug: 'load-injection' },
            { ...t('Load injection performance', 'Производительность генерации нагрузки', '负载注入性能', 'Rendimiento de la inyección de carga'), slug: 'load-injection-performance' },
            { ...t('Performance', 'Производительность', '性能', 'Rendimiento'), slug: 'performance' },
            // Generated from public/benchmarks/results.json by scripts/benchmarks.mjs, in English only.
            { ...t('Benchmarks', 'Бенчмарки', '基准测试', 'Pruebas de rendimiento'), slug: 'benchmarks' },
            { ...t('Start-up time', 'Время запуска', '启动时间', 'Tiempo de arranque'), slug: 'startup-time' },
            { ...t('Fast tests', 'Быстрые тесты', '快速测试', 'Pruebas rápidas'), slug: 'fast-tests' },
          ],
        },
        {
          ...t('Security', 'Безопасность', '安全', 'Seguridad'),
          items: [
            { ...t('HTTPS and TLS', 'HTTPS и TLS', 'HTTPS 与 TLS', 'HTTPS y TLS'), slug: 'tls' },
            { ...t('Control plane authentication', 'Аутентификация API управления', '控制平面认证', 'Autenticación del plano de control'), slug: 'control-plane-auth' },
            { ...t('CORS', 'CORS', 'CORS', 'CORS'), slug: 'cors' },
          ],
        },
        {
          ...t('Proxying', 'Проксирование', '代理', 'Proxy'),
          items: [
            { ...t('Getting started proxying', 'Первые шаги с прокси', '代理入门', 'Primeros pasos con el proxy'), slug: 'proxy' },
            { ...t('Configuring the system under test', 'Настройка тестируемой системы', '配置被测系统', 'Configurar el sistema bajo prueba'), slug: 'configuring-sut' },
            { ...t('Record and replay', 'Запись и воспроизведение', '录制与回放', 'Grabar y reproducir'), slug: 'record-and-replay' },
            { ...t('Verifying proxied requests', 'Проверка проксированных запросов', '验证代理请求', 'Verificar peticiones proxificadas'), slug: 'proxy-verification' },
            { ...t('Debugging proxied traffic', 'Отладка проксированного трафика', '调试代理流量', 'Depurar tráfico proxificado'), slug: 'debugging-proxied-traffic' },
            { ...t('Network latency', 'Сетевые задержки', '网络延迟', 'Latencia de red'), slug: 'network-latency' },
            { ...t('Isolating a single service', 'Изоляция одного сервиса', '隔离单个服务', 'Aislar un servicio'), slug: 'isolating-single-service' },
          ],
        },
        {
          ...t('Operations', 'Эксплуатация', '运维', 'Operación'),
          items: [
            { ...t('Configuration', 'Конфигурация', '配置', 'Configuración'), slug: 'configuration' },
            { ...t('Logging and debugging', 'Логи и отладка', '日志与调试', 'Registro y depuración'), slug: 'debugging' },
            { ...t('Troubleshooting', 'Устранение неполадок', '故障排除', 'Solución de problemas'), slug: 'troubleshooting' },
            { ...t('Operations', 'Эксплуатация', '运维', 'Operación'), slug: 'operations' },
            { ...t('Centralised deployment', 'Централизованное развёртывание', '集中部署', 'Despliegue centralizado'), slug: 'centralised-deployment' },
            { ...t('Observability', 'Наблюдаемость', '可观测性', 'Observabilidad'), slug: 'observability' },
            { ...t('Dashboard privacy', 'Приватность панели', '控制台隐私', 'Privacidad del panel'), slug: 'dashboard-privacy' },
            { ...t('API reference', 'Справочник API', 'API 参考', 'Referencia de la API'), slug: 'api' },
          ],
        },
        {
          ...t('Where to get it', 'Где взять', '获取方式', 'Dónde conseguirlo'),
          items: [
            { ...t('Installation', 'Установка', '安装', 'Instalación'), slug: 'installation' },
            { ...t('Helm and Kubernetes', 'Helm и Kubernetes', 'Helm 与 Kubernetes', 'Helm y Kubernetes'), slug: 'kubernetes' },
            { ...t('Postman and Bruno', 'Postman и Bruno', 'Postman 与 Bruno', 'Postman y Bruno'), slug: 'api-collections' },
          ],
        },
      ],
      plugins: [
        // A broken internal link or anchor fails the build: every page is staged from a file of the repository, so a
        // link that stops resolving is a heading or a file renamed there, and the build is where to hear of it. A
        // translation's link to a page not translated yet is to that page's English fallback in its language.
        starlightLinksValidator({ errorOnRelativeLinks: true, errorOnInvalidHashes: true, errorOnFallbackPages: false }),
      ],
    }),
  ],
})
