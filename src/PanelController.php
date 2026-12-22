<?php

namespace skeeks\cms\ai;

use skeeks\cms\ai\service\AiAccess;
use skeeks\cms\ai\service\ChatApi;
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

    public function actionSidebar(string $q = '')
    {
        Yii::$app->response->format = Response::FORMAT_JSON;
        $scope = ['owner_id'=>Yii::$app->user->id, 'site_id'=>Yii::$app->skeeks->site->id];
        $request = Yii::$app->request;
        $moved = null;
        if ($request->isPost) {
            $data = json_decode($request->rawBody,true);
            $where = $scope + ['id'=>(int)($data['id'] ?? 0)];
            if (!(new \yii\db\Query())->from('{{%cms_ai_chat}}')->where($where)->exists()) {
                throw new \yii\web\NotFoundHttpException();
            }
            if (isset($data['pin']) && is_bool($data['pin'])) {
                Yii::$app->db->createCommand()->update('{{%cms_ai_chat}}',['is_pinned'=>(int)$data['pin']],$where)->execute();
            } elseif (is_array($data) && array_key_exists('project',$data)) {
                // To another SkeekS AI project (null — out of projects): the service checks the rights and moves the files.
                if ($data['project'] !== null && !is_int($data['project'])) { throw new BadRequestHttpException(); }
                try {
                    $moved = ChatApi::move($where['id'], $data['project']);
                } catch (HttpException $e) {
                    Yii::$app->response->statusCode = $e->statusCode;
                    return ['error'=>$e->getMessage()];
                }
            } else { throw new BadRequestHttpException(); }
        } elseif (!$request->isGet) { throw new \yii\web\MethodNotAllowedHttpException(); }

        // Projects of SkeekS AI open to the employee (the rights are the service's).
        $projects = array_map(static fn(array $p) => ['id'=>$p['id'],'name'=>$p['name']], Projects::list());
        $names = array_column($projects,'name','id');
        $query = (new \yii\db\Query())->from(['c'=>'{{%cms_ai_chat}}'])->where($scope);
        $q = trim($q);
        if (mb_strlen($q)>200) { throw new BadRequestHttpException(); }
        if ($q !== '') {
            $matches = (new \yii\db\Query())->select('m.id')->from(['m'=>'{{%cms_ai_chat_message}}'])
                ->where('m.chat_id = c.id')->andWhere(['like','m.text',$q]);
            $query->andWhere(['or',['like','c.title',$q],['exists',$matches]]);
        }
        // State for the list: a run in progress or an action waiting for confirmation.
        $working = (new \yii\db\Query())->from(['r'=>ChatApi::RUN])->where('r.chat_id = c.id')->andWhere(['r.status'=>ChatApi::ACTIVE]);
        $rows = $query->select(['c.id','c.title','project_id'=>new \yii\db\Expression('COALESCE(c.move_project_id, c.ai_project_id)'),'c.is_pinned','draft'=>'c.workspace_changed','removed'=>new \yii\db\Expression("c.workspace_state = 'removed'"),
                'working'=>new \yii\db\Expression('EXISTS(' . $working->select('r.id')->createCommand()->rawSql . ')'),
                'waiting'=>new \yii\db\Expression('c.pending IS NOT NULL')])
            ->orderBy(['c.updated_at'=>SORT_DESC,'c.id'=>SORT_DESC])->all();
        foreach ($rows as &$row) {
            if (!isset($names[$row['project_id']])) { $row['project_id'] = null; }
            $row['working'] = (bool)$row['working'];
            $row['waiting'] = (bool)$row['waiting'];
            $row['draft'] = $row['draft'] === null ? 0 : (int)$row['draft'];
            $row['removed'] = (bool)$row['removed'];
        }
        return ['chats'=>$rows,'projects'=>$projects] + ($moved ? ['moved'=>$moved] : []);
    }

    public function actionApi(string $op)
    {
        $request = Yii::$app->request;
        $response = Yii::$app->response;
        $get = ['history', 'events', 'file', 'settings', 'usage'];
        $post = ['message', 'confirm', 'reject', 'cancel', 'settings', 'rename', 'delete', 'steer'];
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
                    $chat = $request->get('chat');
                    return ChatApi::chat($chat === null || $chat === '' ? null : (int)$chat, (int)$request->get('company') ?: null);
                case 'usage':
                    return ChatApi::usage((int)$request->get('chat') ?: null);
                case 'events':
                    return ChatApi::events((int)$request->get('chat'), (int)$request->get('after'));
                case 'message':
                    $files = $this->attachments($data['uploads'] ?? []);
                    unset($data['uploads']);
                    return ChatApi::send($data, $files);
                case 'confirm':
                    return ChatApi::confirm((int)($data['chatId'] ?? 0), (string)($data['id'] ?? ''));
                case 'reject':
                    ChatApi::reject((int)($data['chatId'] ?? 0), (string)($data['id'] ?? ''));
                    return ['ok' => true];
                case 'cancel':
                    return ChatApi::cancel((int)($data['chatId'] ?? 0), (int)($data['runId'] ?? 0));
                case 'steer':
                    return ChatApi::steer((int)($data['chatId'] ?? 0), (int)($data['runId'] ?? 0), (string)($data['message'] ?? ''));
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
        $shared = \skeeks\cms\ai\service\ProjectRulesStore::shared();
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
