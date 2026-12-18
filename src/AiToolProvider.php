<?php

namespace skeeks\cms\ai;

use skeeks\cms\ai\service\AiAccess;
use skeeks\cms\mcp\tools\McpToolProviderInterface;

/**
 * Tools of the site panel for the SkeekS AI executor: shared project files and, where the
 * project configured them (params aiJobEndpoint), background site drafts. Absent while
 * SkeekS AI is off; each requires AiAccess::PERMISSION (cmsMcp.toolPermissions in the config).
 */
final class AiToolProvider implements McpToolProviderInterface
{
    public const TOOLS = ['cms_ai_project_files_list', 'cms_ai_project_files_read', 'cms_ai_project_files_save', DraftJob::TOOL];

    public function getTools(): array
    {
        if (!AiAccess::configured()) {
            return [];
        }
        $tools = ProjectFiles::tools();
        if (DraftJob::enabled()) {
            $tools[] = DraftJob::tool();
        }
        return $tools;
    }
}
