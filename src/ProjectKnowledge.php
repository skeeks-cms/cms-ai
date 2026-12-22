<?php
namespace skeeks\cms\ai;

use skeeks\cms\ai\service\Projects;

/** Rules and skills of a project; the rights and the storage are the central service's (Projects). */
final class ProjectKnowledge
{
    public static function settings(?int $project, array $data): array
    {
        return ($data['op'] ?? '') === 'saveSettings' ? Projects::saveSettings($project, $data) : Projects::settings($project);
    }
}
