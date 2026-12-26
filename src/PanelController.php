<?php

namespace skeeks\cms\ai;

use skeeks\cms\ai\service\AiAccess;
use skeeks\cms\ai\service\Approval;
use skeeks\cms\ai\service\ChatApi;
use skeeks\cms\ai\service\ChatList;
use skeeks\cms\ai\service\MemoryProposal;
use skeeks\cms\ai\service\SiteBrief;
use skeeks\cms\ai\service\SiteOrders;
use skeeks\cms\ai\service\ProjectLinks;
use skeeks\cms\ai\service\Reverts;
use skeeks\cms\ai\service\ProjectTargets;
use skeeks\cms\ai\service\Projects;
use skeeks\cms\ai\service\Workspace;
use skeeks\cms\services\TemporaryUploads;
use Yii;
use yii\web\BadRequestHttpException;
use yii\web\Controller;
use yii\web\HttpException;
use yii\web\Response;

/**
 * Panel endpoints of the employee's browser session. Chats, runs and events are
 * operations of SkeekS AI API v1 (ChatApi); the panel never waits for the engine.
 */
final class PanelController extends Controller
{
    public function beforeAction($action)
    {
        Yii::$app->response->headers->set('Cache-Control', 'no-store');
        // 404 while SkeekS AI is off, 403 for a guest or a user without the SkeekS AI right.
        AiAccess::ensure();
        if (!parent::beforeAction($action)) {
            return false;
        }
        // Event polling and file reads must not serialize behind the PHP session lock.
        Yii::$app->session->close();
        return true;
    }

    /**
     * «Файлы проекта» over the executor's folders (skeeks/cms-ai-service Workspace: it checks the rights for every
     * file and forwards the operation by project and chat; no path of the machine is ever shown).
     *
     * A project is named by `project` (its number; absent — the site's former project), a draft by `chat`; the service
     * answers 404 for a project the employee is not in.
     *
     *   GET  files?op=list[&project=|&chat=]  files of the project or of the chat's draft
     *   GET  files?op=read&path=[&chat=]      a file (inline only for raster images; HTML is shown by the panel in a sandbox)
     *   GET  files?op=archive[&path=][&chat=] a ZIP of the project, a folder or the draft
     *   GET  files?op=diff&chat=[&path=]      the draft against the project (a file's text diff with path)
     *   POST files?op=upload                  multipart: file, path, expect (git id of the replaced version, "none" for a new file), chat
     *   POST files?op=delete                  {path, chat?}
     *   POST files?op=transfer                {chat, files?, resolutions?}   «Перенести в проект»
     *   POST files?op=refresh                 {chat, resolutions?}           «Обновить из проекта»
     *   POST files?op=dismiss                 {chat}                         decline the agent's proposal to transfer
     *   POST files?op=save                    {chat, id, path}               «Сохранить в проект» of an attachment
     *   GET  files?op=trash                   the project's trash (administrator): what can come back and until when
     *   POST files?op=removeProject           {confirm}                      the project's files to the trash (the name typed)
     *   POST files?op=restore                 {id}                           a trash entry back
     */
    public function actionFiles(string $op)
    {
        $request = Yii::$app->request;
        $response = Yii::$app->response;
        $get = ['list', 'read', 'archive', 'diff', 'trash'];
        $post = ['upload', 'delete', 'transfer', 'refresh', 'dismiss', 'save', 'removeProject', 'restore'];
        if (!($request->isGet && in_array($op, $get, true)) && !($request->isPost && in_array($op, $post, true))) {
            throw new HttpException(405);
        }
        $chat = $project = static fn($value): ?int => $value === null || $value === '' ? null : (int)$value;
        try {
            if ($op === 'read') {
                $file = Workspace::read($chat($request->get('chat')), (string)$request->get('path'), $project($request->get('project')));
                $mime = Workspace::mime($file['name']);
                $response->headers->set('X-Content-Type-Options', 'nosniff');
                $response->headers->set('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
                if ($file['sha']) {
                    $response->headers->set('X-Skeeks-AI-Sha', $file['sha']);
                }
                $inline = Workspace::inline($mime) && (bool)$request->get('inline');
                return $response->sendContentAsFile($file['content'], $file['name'], ['mimeType' => $inline ? $mime : 'application/octet-stream', 'inline' => $inline]);
            }
            if ($op === 'archive') {
                $temp = tempnam(sys_get_temp_dir(), 'sx-ai-zip');
                $name = Workspace::archive($chat($request->get('chat')), (string)$request->get('path', ''), $temp, $project($request->get('project')));
                $response->on(Response::EVENT_AFTER_SEND, static function () use ($temp) { @unlink($temp); });
                return $response->sendFile($temp, $name, ['mimeType' => 'application/zip']);
            }
            $response->format = Response::FORMAT_JSON;
            switch ($op) {
                case 'list':
                    return Workspace::listing($chat($request->get('chat')), $project($request->get('project')));
                case 'trash':
                    return Workspace::trashList($project($request->get('project')));
                case 'diff':
                    $path = $request->get('path');
                    return Workspace::diff((int)$request->get('chat'), $path === null || $path === '' ? null : (string)$path);
                case 'upload':
                    $file = \yii\web\UploadedFile::getInstanceByName('file');
                    if (!$file || $file->error !== UPLOAD_ERR_OK) {
                        throw new BadRequestHttpException('Файл не получен.');
                    }
                    if ($file->size > 50 * 1048576) {
                        throw new BadRequestHttpException('Файл больше 50 МБ — такой файл в проект не загружается.');
                    }
                    $expect = $request->post('expect');
                    return Workspace::upload($chat($request->post('chat')), (string)$request->post('path'), (string)file_get_contents($file->tempName),
                        $expect === null || $expect === '' ? null : ($expect === 'none' ? '' : (string)$expect), $project($request->post('project')));
            }
            $data = json_decode($request->rawBody, true);
            if (!is_array($data)) {
                throw new BadRequestHttpException();
            }
            switch ($op) {
                case 'delete':
                    return Workspace::delete($chat($data['chat'] ?? null), (string)($data['path'] ?? ''), $project($data['project'] ?? null));
                case 'transfer':
                    return Workspace::transfer((int)($data['chat'] ?? 0), is_array($data['files'] ?? null) ? $data['files'] : [],
                        is_array($data['resolutions'] ?? null) ? $data['resolutions'] : []);
                case 'refresh':
                    return Workspace::refresh((int)($data['chat'] ?? 0), is_array($data['resolutions'] ?? null) ? $data['resolutions'] : []);
                case 'dismiss':
                    Workspace::dismissProposal((int)($data['chat'] ?? 0));
                    return ['ok' => true];
                case 'save':
                    return Workspace::saveAttachment((int)($data['chat'] ?? 0), (int)($data['id'] ?? 0), (string)($data['path'] ?? ''));
                case 'removeProject':
                    return Workspace::trashProject((string)($data['confirm'] ?? ''), $project($data['project'] ?? null));
                case 'restore':
                    return Workspace::restoreProject((int)($data['id'] ?? 0));
            }
        } catch (HttpException $e) {
            $response->format = Response::FORMAT_JSON;
            $response->statusCode = $e->statusCode;
            return ['error' => $e->getMessage()];
        }
        throw new HttpException(405);
    }

    /**
     * The list on the left (skeeks/cms-ai-service ChatList).
     *
     *   GET  sidebar[?recent=N]   pinned chats, projects with their last chats, N latest chats without a project
     *   GET  sidebar?q=           the search: {projects, chats, more}
     *   POST sidebar              {id, pin} or {id, project: number|null} — «Перенести в проект»; answers with {moved?}
     */
    public function actionSidebar(string $q = '', int $recent = ChatList::RECENT)
    {
        $request = Yii::$app->request;
        return $this->json(function () use ($request, $q, $recent) {
            if ($request->isGet) {
                return trim($q) !== '' ? ChatList::search($q) : ChatList::sidebar($recent);
            }
            $data = $this->body();
            $id = (int)($data['id'] ?? 0);
            if (is_bool($data['pin'] ?? null)) {
                ChatApi::pin($id, $data['pin']);
                return ['ok' => true];
            }
            // To another SkeekS AI project (null — out of projects): the service checks the rights and moves the files.
            if (array_key_exists('project', $data) && ($data['project'] === null || is_int($data['project']))) {
                return ['moved' => ChatApi::move($id, $data['project'])];
            }
            throw new BadRequestHttpException();
        });
    }

    /**
     * Projects of SkeekS AI (skeeks/cms-ai-service Projects: every method checks the rights itself — nothing is checked here).
     *
     *   GET  projects?op=list&state=             archived or deleted projects (active ones come with the sidebar)
     *   GET  projects?op=get&id=                 the project's page: its data, members and the first own chats
     *   GET  projects?op=chats&id=&offset=       the next own chats of the project
     *   GET  projects?op=candidates&id=&q=       whom one can add
     *   GET  projects?op=payers                  services that can pay for a project
     *   GET  projects?op=records&kind=&q=        records of a kind to link (ProjectLinks: the rights of the CRM)
     *   GET  projects?op=record&record=          a card's record: its projects, the name and the links of a new one
     *   GET  projects?op=sites&q=                sites without a project one may attach (ProjectTargets: the rights of their kind)
     *   GET  projects?op=free                    own projects without a site
     *   GET  projects?op=card&record=            the rows of the card's block, drawn anew
     *   POST projects?op=create                  {name, description, key, target?: "quick_site:5" — the site it manages}
     *   POST projects?op=update                  {id, name?, description?, runMinutes?, account?, owner?}
     *   POST projects?op=archive|unarchive|restore {id}
     *   POST projects?op=delete                  {id, confirm: the name typed}
     *   POST projects?op=addMember|removeMember  {id, user}
     *   POST projects?op=link                    {id, record: "cms_deal:15"}
     *   POST projects?op=unlink                  {id, link: the link's own number}
     *   GET  projects?op=target&id=              the site of the project (ProjectTargets), null — none
     *   POST projects?op=target                  {id, record: "quick_site:5"}; record null takes the site away
     *   GET  projects?op=order&lead=             «Собрать сайт» of a deal with a brief (SiteOrders): whose site, a free address, free sites
     *   POST projects?op=order                   {lead, site | code} the site, its project and the chat with the brief: {project, chat}
     *   POST projects?op=createFor               {record, after, name, description} «Создать проект» of a card
     */
    public function actionProjects(string $op)
    {
        $request = Yii::$app->request;
        return $this->json(function () use ($request, $op) {
            if ($request->isGet) {
                $id = (int)$request->get('id');
                switch ($op) {
                    case 'list':
                        return ['projects' => Projects::list((string)$request->get('state', Projects::ACTIVE))];
                    case 'get':
                        return ['project' => Projects::get($id)] + ChatList::ofProject($id);
                    case 'chats':
                        return ChatList::ofProject($id, (int)$request->get('offset'));
                    case 'candidates':
                        return ['people' => Projects::candidates($id, (string)$request->get('q', ''))];
                    case 'payers':
                        return ['payers' => Projects::payers()];
                    case 'records':
                        return ['records' => ProjectLinks::search((string)$request->get('kind'), (string)$request->get('q', ''))];
                    case 'target':
                        return ['target' => ProjectTargets::get($id)];
                    case 'sites':
                        return ['sites' => ProjectTargets::search((string)$request->get('q', ''))];
                    case 'free':
                        return ['projects' => ProjectTargets::freeProjects()];
                    case 'record':
                        $record = (string)$request->get('record');
                        return ProjectTargets::knows($record) ? ProjectTargets::prepare($record) : ProjectLinks::prepare($record);
                    case 'order':
                        return SiteOrders::prepare((int)$request->get('lead'));
                    case 'card':
                        $record = (string)$request->get('record');
                        if (preg_match('/^order:([1-9][0-9]{0,8})$/D', $record, $m)) {
                            return ['html' => ($lead = SiteOrders::lead((int)$m[1])) ? CardBlock::orderRows($lead) : ''];
                        }
                        ProjectTargets::knows($record) ? ProjectTargets::resolve($record) : ProjectLinks::resolve([$record]);
                        return ['html' => CardBlock::rows($record)];
                }
                throw new HttpException(405);
            }
            $data = $this->body();
            $id = (int)($data['id'] ?? 0);
            switch ($op) {
                case 'create':
                    return ['project' => Projects::create(array_intersect_key($data, ['name' => 1, 'description' => 1, 'key' => 1, 'target' => 1]))];
                case 'update':
                    return ['project' => Projects::update($id, array_diff_key($data, ['id' => 1]))];
                case 'archive':
                    return ['project' => Projects::archive($id)];
                case 'unarchive':
                    return ['project' => Projects::unarchive($id)];
                case 'delete':
                    return ['project' => Projects::delete($id, (string)($data['confirm'] ?? ''))];
                case 'restore':
                    return ['project' => Projects::restore($id)];
                case 'addMember':
                    return ['members' => Projects::addMember($id, (int)($data['user'] ?? 0))];
                case 'removeMember':
                    return ['members' => Projects::removeMember($id, (int)($data['user'] ?? 0))];
                case 'link':
                    return ['links' => ProjectLinks::add($id, is_string($data['record'] ?? null) ? $data['record'] : '')];
                case 'unlink':
                    return ['links' => ProjectLinks::remove($id, (int)($data['link'] ?? 0))];
                case 'target':
                    if (array_key_exists('record', $data) && $data['record'] === null) {
                        ProjectTargets::remove($id);
                        return ['target' => null];
                    }
                    return ['target' => ProjectTargets::set($id, is_string($data['record'] ?? null) ? $data['record'] : '')];
                case 'order':
                    return SiteOrders::create((int)($data['lead'] ?? 0), array_intersect_key($data, ['site' => 1, 'code' => 1]));
                case 'createFor':
                    $record = is_string($data['record'] ?? null) ? $data['record'] : '';
                    return ['project' => ProjectTargets::knows($record) ? ProjectTargets::create($record, $data)
                        : ProjectLinks::create($record, array_intersect_key($data, ['name' => 1, 'description' => 1, 'after' => 1]))];
            }
            throw new HttpException(405);
        });
    }

    /** An operation answered in JSON; a refusal of the service — its status with the text for a person. */
    private function json(callable $operation): array
    {
        $response = Yii::$app->response;
        $response->format = Response::FORMAT_JSON;
        if (!Yii::$app->request->isGet && !Yii::$app->request->isPost) {
            throw new HttpException(405);
        }
        try {
            return $operation();
        } catch (HttpException $e) {
            $response->statusCode = $e->statusCode;
            return ['error' => $e->getMessage()];
        }
    }

    private function body(): array
    {
        $data = json_decode(Yii::$app->request->rawBody, true);
        if (!is_array($data)) {
            throw new BadRequestHttpException();
        }
        return $data;
    }

    public function actionApi(string $op)
    {
        $request = Yii::$app->request;
        $response = Yii::$app->response;
        $get = ['history', 'events', 'file', 'settings', 'usage', 'revertPlan'];
        $post = ['message', 'confirm', 'reject', 'cancel', 'settings', 'rename', 'delete', 'steer', 'approval', 'revert', 'memorySave', 'memoryDismiss', 'briefSave', 'briefBuild'];
        if (!($request->isGet && in_array($op, $get, true)) && !($request->isPost && in_array($op, $post, true))) {
            throw new HttpException(405);
        }
        $data = [];
        if ($request->isPost) {
            $data = json_decode($request->rawBody, true);
            if (!is_array($data)) {
                throw new BadRequestHttpException();
            }
        }
        if ($op === 'file') {
            try {
                $file = ChatApi::file((int)$request->get('chat'), (int)$request->get('id'));
            } catch (HttpException $e) {
                $response->statusCode = $e->statusCode;
                $response->format = Response::FORMAT_JSON;
                return ['error' => $e->getMessage()];
            }
            $response->headers->set('X-Content-Type-Options', 'nosniff');
            // Only raster images are shown in the chat; any other file is downloaded.
            return $response->sendContentAsFile($file['content'], $file['name'], [
                'mimeType' => $file['inline'] ? $file['mime'] : 'application/octet-stream', 'inline' => $file['inline'],
            ]);
        }
        $response->format = Response::FORMAT_JSON;
        try {
            switch ($op) {
                case 'history':
                    if ($request->get('new')) {
                        // A chat not started yet: in the project it is going to be opened in, or without one; `record` — the card's.
                        return ChatApi::blank((int)$request->get('project') ?: null, is_string($record = $request->get('record')) ? $record : null);
                    }
                    $chat = $request->get('chat');
                    return ChatApi::chat($chat === null || $chat === '' ? null : (int)$chat);
                case 'usage':
                    return ChatApi::usage((int)$request->get('chat') ?: null);
                case 'events':
                    return ChatApi::events((int)$request->get('chat'), (int)$request->get('after'));
                case 'message':
                    $files = $this->attachments($data['uploads'] ?? []);
                    unset($data['uploads']);
                    return ChatApi::send($data, $files);
                case 'confirm':
                    return ChatApi::confirm((int)($data['chatId'] ?? 0), (string)($data['id'] ?? ''), ($data['rest'] ?? null) === true);
                case 'reject':
                    ChatApi::reject((int)($data['chatId'] ?? 0), (string)($data['id'] ?? ''));
                    return ['ok' => true];
                case 'cancel':
                    return ChatApi::cancel((int)($data['chatId'] ?? 0), (int)($data['runId'] ?? 0));
                case 'steer':
                    return ChatApi::steer((int)($data['chatId'] ?? 0), (int)($data['runId'] ?? 0), (string)($data['message'] ?? ''));
                case 'approval':
                    // How the changes of the chat are confirmed: `ask` or `auto` («Подтверждать за меня»); the service decides whether it may.
                    return Approval::set((int)($data['chatId'] ?? 0), is_string($data['mode'] ?? null) ? $data['mode'] : '');
                case 'revertPlan':
                    // «Вернуть как было»: what will come back and what will not, before it is started. Only numbers come from the window.
                    return Reverts::plan((int)$request->get('chat'), (int)$request->get('message'));
                case 'revert':
                    return Reverts::start((int)($data['chatId'] ?? 0), (int)($data['message'] ?? 0));
                case 'memorySave':
                    // A record proposed for the project's memory: the service checks the right and what is saved.
                    return MemoryProposal::save((int)($data['chatId'] ?? 0), (string)($data['id'] ?? ''), $data['texts'] ?? null);
                case 'memoryDismiss':
                    MemoryProposal::dismiss((int)($data['chatId'] ?? 0), (string)($data['id'] ?? ''));
                    return ['ok' => true];
                case 'briefSave':
                    // A line of the site's brief corrected by the person; the service checks the right and the value.
                    return SiteBrief::save((int)($data['chatId'] ?? 0), (int)($data['revision'] ?? 0), is_string($data['field'] ?? null) ? $data['field'] : '', $data['value'] ?? null);
                case 'briefBuild':
                    return SiteBrief::build((int)($data['chatId'] ?? 0), (int)($data['revision'] ?? 0), ($data['each'] ?? null) === true, ($data['strong'] ?? null) === true);
                case 'rename':
                    ChatApi::rename((int)($data['chatId'] ?? 0), (string)($data['title'] ?? ''));
                    return ['ok' => true];
                case 'delete':
                    ChatApi::delete((int)($data['chatId'] ?? 0));
                    return ['ok' => true];
                case 'settings':
                    return $this->settings($request->isPost ? ['op' => 'saveSettings'] + $data : ['op' => 'settings', 'project' => $request->get('project')]);
            }
        } catch (HttpException $e) {
            $response->statusCode = $e->statusCode;
            return ['error' => $e->getMessage()];
        }
        throw new HttpException(405);
    }

    private function settings(array $data): array
    {
        $project = ProjectKnowledge::settings(($data['project'] ?? '') === '' ? null : (int)$data['project'], $data);
        $shared = \skeeks\cms\ai\service\ProjectRulesStore::shared($project['project'] !== null ? (ProjectTargets::row((int)$project['project'])['kind'] ?? null) : null);
        return $project + ['globalRules' => $shared['rules'], 'globalSkills' => $shared['skills']];
    }

    /** @return array [['name' => string, 'bytes' => string]] — up to 4 files of 25 MB each (kept in the executor's store). */
    private function attachments($tokens): array
    {
        if (!is_array($tokens) || count($tokens) > Workspace::MAX_FILES) {
            throw new BadRequestHttpException('Можно приложить до четырёх файлов.');
        }
        $files = [];
        foreach ($tokens as $token) {
            $path = is_string($token) ? TemporaryUploads::path($token) : null;
            if (!$path || filesize($path) > Workspace::MAX_ATTACHMENT) {
                throw new BadRequestHttpException('Проверьте вложения: каждый файл — до 25 МБ.');
            }
            $files[] = ['name' => TemporaryUploads::name($token), 'bytes' => (string)file_get_contents($path)];
        }
        return $files;
    }
}
