<?php
/**
 * SkeekS AI panel in the administration. Routes answer 404 while SkeekS AI is off
 * (no params cmsAi) and 403 without the SkeekS AI right (skeeks\cms\ai\service\AiAccess).
 */

use skeeks\cms\ai\AiToolProvider;
use skeeks\cms\ai\ChatStoreController;
use skeeks\cms\ai\PanelBootstrap;
use skeeks\cms\ai\PanelController;
use skeeks\cms\ai\PreviewController;

return [
    'bootstrap' => [PanelBootstrap::class],
    'controllerMap' => [
        'ai-panel' => PanelController::class,
        'ai-preview' => PreviewController::class,
        'ai-chat-store' => ChatStoreController::class,
    ],
    'params' => [
        'cmsMcp' => ['toolProviders' => ['cms-ai' => AiToolProvider::class]],
    ],
];
