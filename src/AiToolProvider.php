<?php

namespace skeeks\cms\ai;

use skeeks\cms\ai\service\AiAccess;
use skeeks\cms\mcp\tools\McpToolProviderInterface;

/**
 * Tools of the site panel for the SkeekS AI executor: where the project configured them (params aiJobEndpoint),
 * background site drafts. Absent while SkeekS AI is off; each requires AiAccess::PERMISSION (cmsMcp.toolPermissions
 * in the config). Project files are no tools any more: an engine works with its folder by itself (step З1в-5).
 */
final class AiToolProvider implements McpToolProviderInterface
{
    public const TOOLS = [DraftJob::TOOL];

    public function getTools(): array
    {
        if (!AiAccess::configured()) {
            return [];
        }
        return DraftJob::enabled() ? [DraftJob::tool()] : [];
    }
}
