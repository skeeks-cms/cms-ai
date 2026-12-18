# skeeks/cms-ai

Панель SkeekS AI для сайтов на SkeekS CMS: чат сотрудника в административной части, контекст карточки компании, вложения, память и навыки сайта, общие файлы проекта.

Чаты, запуски, права и связь с исполнителем — пакет [`skeeks/cms-ai-service`](https://github.com/skeeks-cms/cms-ai-service), он ставится вместе с этим пакетом. Установка, параметры включения и права описаны в его [README](https://github.com/skeeks-cms/cms-ai-service/blob/main/README.md). Правила разработки — [AGENTS.md](AGENTS.md).

```
composer require skeeks/cms-ai
php yii cms/migrate
php yii rbac/init
```

Без параметров `cmsAi` панель не показывается и её адреса отвечают 404. С параметрами кнопка «SkeekS AI» появляется в шапке административной части и в карточке компании только у пользователей с правом `cmsAi/use` (по умолчанию — администраторы).

План и решения — [platform-plan, crm/ai.md](https://github.com/skeeks-cms/platform-plan/blob/main/crm/ai.md).
