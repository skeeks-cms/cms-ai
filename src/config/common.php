<?php
/**
 * SkeekS AI panel: tool rights and, where the project configured them, background site drafts.
 * Rights, the run job type and its queue come from skeeks/cms-ai-service.
 *
 * @var array $params
 */

use skeeks\cms\ai\AiToolProvider;
use skeeks\cms\ai\DraftJob;
use skeeks\cms\ai\DraftJobHandler;
use skeeks\cms\ai\service\AiAccess;

$config = [
    'components' => [
        'cmsMcp' => [
            'toolPermissions' => array_fill_keys(AiToolProvider::TOOLS, AiAccess::PERMISSION),
        ],
    ],
];

// Pilot tool "site drafts": the project gives params aiJobEndpoint (and its storage cluster).
if (!empty($params['aiJobEndpoint']['url'])) {
    $config['params']['aiJobEndpoint'] = $params['aiJobEndpoint'];
    $config['params']['aiJobStorageCluster'] = $params['aiJobStorageCluster'] ?? null;
    $config['components']['jobRegistry']['types'][DraftJob::TYPE] = [
        'type' => DraftJob::TYPE, 'handler' => DraftJobHandler::class, 'queue' => 'ai-drafts',
        'title' => 'Черновики сайта', 'maxAttempts' => 3, 'idempotent' => true, 'timeout' => 75, 'leaseSeconds' => 60,
    ];
    $config['components']['jobQueueFactory']['queues']['ai-drafts'] = [];
}

return $config;
