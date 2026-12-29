<?php

namespace skeeks\cms\ai;

use skeeks\cms\ai\service\AiAccess;
use skeeks\cms\ai\service\Approval;
use skeeks\cms\ai\service\ChatApi;
use skeeks\cms\ai\service\Projects;
use skeeks\cms\ai\service\Reverts;
use skeeks\cms\ai\service\RunBridge;
use skeeks\cms\ai\service\RunCredentials;
use skeeks\cms\ai\service\Servers;
use skeeks\cms\mcp\controllers\BearerAuthenticatedController;
use skeeks\cms\models\CmsUser;
use Yii;
use yii\db\Query;
use yii\helpers\Url;
use yii\web\BadRequestHttpException;
use yii\web\ForbiddenHttpException;
use yii\web\NotFoundHttpException;
use yii\web\Response;
use yii\web\UnauthorizedHttpException;

/**
 * The bridge of SkeekS AI: what the executor may ask about the run it was given (skeeks-ai-runner README, «Договор с сервисом»).
 *
 * Two keys: that of the executor (X-Skeeks-AI-Bridge) — which of our servers it is, and only runs of that server are open to it; the link key of the run (Authorization) — which
 * run, and with it which employee and chat. The link key opens operations of this run under its current lease only, and only
 * here: REST and MCP of the CRM do not know it. A CRM token opens the background site drafts and the project settings of the
 * pilot (`draftStep`, `settings`), and a run handed over before link keys appeared — nothing of any other run.
 *
 * A run in the mode «Подтверждать за меня» (Approval) works on a site open to everybody without the CRM: it gets the employee's
 * own messages and files, and the answers and files of runs in this same mode — never an answer that may quote the CRM.
 */
final class ChatStoreController extends BearerAuthenticatedController
{
    /** Operations on the run's chat besides RunBridge::OPS. */
    private const RUN_OPS = ['get', 'file', 'previewTree', 'catalogSeen', 'bindEngine', 'thread'];
    private const CHAT = '{{%cms_ai_chat}}';
    private const SESSION = '{{%cms_ai_engine_session}}';
    private const MESSAGE = '{{%cms_ai_chat_message}}';

    protected function resourceUri(): string
    {
        return rtrim(Url::to($this->mcp()->restResourceRoute, true), '/');
    }

    public function actionIndex(): array
    {
        $request = Yii::$app->request;
        Yii::$app->response->format = Response::FORMAT_JSON;
        Yii::$app->response->headers->set('Cache-Control', 'no-store');
        if (!AiAccess::configured()) {
            throw new NotFoundHttpException();
        }
        // Every server has a key of its own (Servers): it says who asks.
        $server = Servers::byKey((string)$request->headers->get('X-Skeeks-AI-Bridge'));
        if (!$request->isPost || $server === null) {
            throw new ForbiddenHttpException();
        }
        $data = json_decode($request->rawBody, true, 32);
        if (!is_array($data) || !is_string($data['op'] ?? null)) {
            throw new BadRequestHttpException();
        }
        $op = $data['op'];
        $run = preg_match('/^Bearer\s+(\S+)$/iD', (string)$request->headers->get('Authorization'), $m) ? RunCredentials::linkedRun($m[1]) : null;
        // A run is open to the server it was made on and to no other; without a link key — only the first one, for what is from before link keys.
        if ($server !== ($run ? Servers::ofRun($run) : Servers::MAIN)) {
            throw new ForbiddenHttpException();
        }
        $token = $run ? $this->ofRun($run, $op, $data) : $this->authenticateBearer();
        // The run is the employee's: losing the right stops the executor at its next call.
        AiAccess::ensure();
        $scope = ['owner_id' => (int)Yii::$app->user->id, 'site_id' => (int)Yii::$app->skeeks->site->id];
        $db = Yii::$app->db;
        $chats = (new Query())->from(self::CHAT)->where($scope);
        if ($op === 'draftStep') { return DraftJob::step($data,$token); }
        if (in_array($op, ['settings','saveSettings'], true)) {
            return ProjectKnowledge::settings(isset($data['project']) ? (int)$data['project'] : null, $data);
        }
        if (!$run && !$this->handedOverBefore($data)) {
            throw new ForbiddenHttpException();
        }
        $where = $scope + ['id' => (int)($data['id'] ?? 0)];
        $siteOnly = $run && Approval::ofRun($run);
        if ($run && Reverts::is($run) && !in_array($op, RunBridge::OPS, true)) {
            // «Вернуть как было» needs nothing of the chat.
            throw new ForbiddenHttpException();
        }
        return $db->transaction(function () use ($db,$data,$op,$where,$chats,$token,$siteOnly) {
            $executor = in_array($op, RunBridge::OPS, true);
            if ($executor) {
                $db->createCommand('SELECT id FROM {{%cms_ai_chat}} WHERE id=:id FOR UPDATE',[':id'=>$where['id']])->queryScalar();
            }
            $chat = $chats->andWhere(['id'=>$where['id']])->one();
            if (!$chat) {
                throw new NotFoundHttpException();
            }
            // Nothing of the chat goes to the executor once its owner has left the chat's project.
            Projects::ofChat($chat);
            if ($executor) {
                return RunBridge::handle($op,$chat,$data);
            }
            if ($op === 'previewTree') {
                $treeId = (int)$data['treeId'];
                $api = Yii::$app->cmsMcp;
                if (!$token) {
                    throw new BadRequestHttpException('У поручения нет доступа к разделам CRM.');
                }
                $record = $api->executeTool('cms_tree_get', ['id'=>$treeId], $token);
                if ((int)$record['cms_site_id'] !== (int)$chat['site_id']) {
                    throw new ForbiddenHttpException();
                }
                if ($record['published']) {
                    $path = parse_url($record['url'], PHP_URL_PATH);
                    if (!is_string($path) || !preg_match('~^/(?!/)[^\\\\?#]*$~D', $path)) {
                        throw new BadRequestHttpException('Некорректный адрес раздела.');
                    }
                    return ['path'=>$path];
                }
                $ticket = Yii::$app->security->generateRandomString(48);
                if (!Yii::$app->cache->set(['ai-preview',$ticket],[(int)$chat['site_id'],$treeId],60)) {
                    throw new \RuntimeException('Не удалось подготовить предпросмотр.');
                }
                return ['path'=>Url::to(['/ai-preview/view','id'=>$treeId]),'ticket'=>$ticket];
            }
            $attachments = (new Query())->from(['a'=>'{{%cms_ai_attachment}}'])
                ->innerJoin(['m'=>self::MESSAGE], 'm.id = a.message_id')->where(['m.chat_id'=>$chat['id']]);
            $open = ['or', ['m.role' => 'user'], ['m.approval' => Approval::AUTO]];
            if ($siteOnly) {
                $attachments->andWhere($open);
            }
            if ($op === 'file') {
                $file = $attachments->select(['a.name','a.store_key'])->andWhere(['a.id'=>(int)$data['fileId']])->one();
                // Attachments live in the executor's store and are read there by their key (no bytes in the database).
                if (!$file || $file['store_key'] === null) {
                    throw new NotFoundHttpException();
                }
                return ['name'=>$file['name'],'key'=>$file['store_key']];
            }
            if ($op === 'get' && $siteOnly) {
                return array_intersect_key($chat, ['id' => 1, 'site_id' => 1, 'ai_project_id' => 1, 'owner_id' => 1, 'engine' => 1]) + [
                    'history' => (new Query())->from(['m' => self::MESSAGE])->where(['m.chat_id' => $chat['id']])->andWhere($open)
                        ->select(['m.id', 'm.role', 'm.text', 'm.approval'])->orderBy('m.id')->all(),
                    'files' => $attachments->select(['a.id','a.name','a.size','a.message_id','a.kind','m.role','key'=>'a.store_key'])->orderBy('a.id')->all(),
                    // Its sessions live only in the folder of this mode (skeeks-ai-runner), the chat keeps the ordinary ones.
                    'engine_sessions' => (object)[], 'catalog_revs' => (object)[],
                ];
            }
            if ($siteOnly && in_array($op, ['catalogSeen', 'bindEngine', 'thread'], true)) {
                return ['ok' => true];
            }
            if ($op === 'get') {
                $sessions = (new Query())->from(self::SESSION)
                    ->where(['chat_id' => $chat['id']])->select(['session_id', 'engine'])->indexBy('engine')->column();
                // A worker from before the migration may still finish its first turn.
                if ($chat['thread_id'] !== null && !isset($sessions['codex'])) {
                    $sessions['codex'] = $chat['thread_id'];
                }
                $chat['engine_sessions'] = (object)$sessions;
                $chat['catalog_revs'] = (object)(new Query())->from(self::SESSION)->where(['chat_id' => $chat['id']])
                    ->andWhere(['not', ['catalog_rev' => null]])->select(['catalog_rev', 'engine'])->indexBy('engine')->column();
                $chat['pending'] = json_decode($chat['pending'] ?? 'null', true);
                $chat['history'] = (new Query())->from(self::MESSAGE)->where(['chat_id'=>$chat['id']])
                    ->select(['id','role','text','approval'])->orderBy('id')->all();
                $chat['draft_job'] = (new Query())->from(['d'=>DraftJob::TABLE])
                    ->innerJoin(['r'=>'{{%cms_job_run}}'],'r.id=d.run_id')
                    ->select(['r.id','r.status','r.job_type','d.done'])->where(['d.chat_id'=>$chat['id']])->orderBy(['r.id'=>SORT_DESC])->one() ?: null;
                $chat['files'] = $attachments->select(['a.id','a.name','a.size','a.message_id','a.kind','m.role','key'=>'a.store_key'])->orderBy('a.id')->all();
                // The record of the chat comes with agentStart, with the rights of the employee checked.
                unset($chat['transfer_proposal'], $chat['company_id'], $chat['record_kind'], $chat['record_id'], $chat['approval'], $chat['approval_record']);
                return $chat;
            }
            if ($op === 'catalogSeen') {
                $rev = (string)($data['rev'] ?? '');
                if (!preg_match('/^[a-f0-9]{32}$/D', $rev)) {
                    throw new BadRequestHttpException();
                }
                $db->createCommand()->update(self::SESSION, ['catalog_rev' => $rev],
                    ['chat_id' => $chat['id'], 'engine' => (string)($data['engine'] ?? '')])->execute();
                return ['ok' => true];
            }
            $changes = ['updated_at' => time()];
            if ($op === 'bindEngine' || $op === 'thread') {
                $engine = $op === 'thread' ? 'codex' : ($data['engine'] ?? null);
                $session = $op === 'thread' ? ($data['thread'] ?? null) : ($data['session'] ?? null);
                if ($engine !== $chat['engine']
                    || !is_string($session) || $session === '' || mb_strlen($session) > 255
                    || ($engine === 'codex' && (!preg_match('/^[a-f0-9-]{36}$/D', $session)
                        || ($chat['thread_id'] !== null && $chat['thread_id'] !== $session)))) {
                    throw new BadRequestHttpException('Некорректная привязка сессии.');
                }
                $binding = ['chat_id' => $chat['id'], 'engine' => $engine];
                $db->createCommand()->upsert(self::SESSION, $binding + ['session_id' => $session], false)->execute();
                $bound = (new Query())->select('session_id')->from(self::SESSION)->where($binding)->scalar();
                if ($bound !== $session) {
                    throw new BadRequestHttpException('Несовпадение сессии движка.');
                }
                if ($engine === 'codex') {
                    $changes['thread_id'] = $session;
                }
            } else {
                throw new BadRequestHttpException();
            }
            $db->createCommand()->update(self::CHAT,$changes,$where)->execute();
            return ['ok'=>true];
        });
    }

    /**
     * The caller shows the link key of $run: signs its employee in and lets only operations of this run and chat under the
     * lease of the latest hand-over. A run that is over answers its own operations (`done`), nothing else. Returns the
     * run's CRM token, null — it has none.
     */
    private function ofRun(array $run, string $op, array $data): ?\skeeks\cms\oauth2\models\CmsOauthAccessToken
    {
        $user = CmsUser::findOne((int)$run['created_by']);
        if (!$user || !$user->is_active) {
            throw new UnauthorizedHttpException();
        }
        $executor = in_array($op, RunBridge::OPS, true);
        if ((int)($data['run'] ?? 0) !== (int)$run['id'] || (int)($data['id'] ?? 0) !== (int)$run['chat_id'] || (!$executor && !in_array($op, self::RUN_OPS, true))) {
            throw new ForbiddenHttpException();
        }
        // RunBridge checks the lease itself: it has to tell a closed run apart. The rest is asked by a living hand-over only.
        if (!$executor && (!in_array($run['status'], ChatApi::ACTIVE, true) || !is_string($run['lease']) || !hash_equals($run['lease'], (string)($data['lease'] ?? '')))) {
            throw new ForbiddenHttpException();
        }
        Yii::$app->user->setIdentity($user);
        return RunCredentials::accessToken($run);
    }

    /** A run handed over by the service before link keys, still going after its update: its key is the employee's CRM token. */
    private function handedOverBefore(array $data): bool
    {
        return (new Query())->from(ChatApi::RUN)->where(['id' => (int)($data['run'] ?? 0), 'chat_id' => (int)($data['id'] ?? 0),
            'created_by' => (int)Yii::$app->user->id, 'link_hash' => null])->andWhere(['not', ['lease' => null]])->exists();
    }
}
