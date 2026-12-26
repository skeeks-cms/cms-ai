<?php

namespace skeeks\cms\ai;

use skeeks\cms\admin\themes\AdminTheme;
use skeeks\cms\ai\client\window\Window;
use skeeks\cms\ai\service\AiAccess;
use skeeks\cms\backend\widgets\BackendShellHeaderWidget;
use skeeks\cms\models\CmsLead;
use skeeks\cms\widgets\admin\CrmCardBlocksWidget;
use yii\base\BootstrapInterface;
use yii\base\Event;
use yii\helpers\Html;

/**
 * Entry points of the SkeekS AI panel in the administration: the header button and the block «SkeekS AI»
 * of CRM cards (CardBlock). Both appear only for a user with the SkeekS AI right on an installation
 * where SkeekS AI is set up (AiAccess::allowed()); the panel endpoints check the same.
 */
final class PanelBootstrap implements BootstrapInterface
{
    public const ROUTES = 'ai-panel/<action:api|sidebar|files|projects>';

    public function bootstrap($app)
    {
        if (!AiAccess::configured()) {
            return;
        }
        $app->urlManager->addRules([self::ROUTES => 'ai-panel/<action>'], false);
        Event::on(BackendShellHeaderWidget::class, BackendShellHeaderWidget::EVENT_BEFORE_RUN, static function ($event) {
            $header = $event->sender;
            if ($header->view->theme instanceof AdminTheme && AiAccess::allowed()) {
                self::assets();
                $header->actions = self::button() . $header->actions;
            }
        });
        Event::on(CrmCardBlocksWidget::class, CrmCardBlocksWidget::EVENT_BLOCKS, static function ($event) {
            if (!AiAccess::allowed()) {
                return;
            }
            if (($html = CardBlock::html($event->owner)) !== '') {
                self::assets();
                $event->blocks['skeeks-ai'] = $html;
            }
            // The brief of a guest from the site and «Собрать сайт» (SiteOrders).
            if ($event->owner instanceof CmsLead && ($html = CardBlock::order($event->owner)) !== '') {
                self::assets();
                $event->blocks['skeeks-ai-brief'] = $html;
                $event->priority['skeeks-ai-brief'] = 40;
            }
        });
    }

    private static function button(): string
    {
        return Html::button('SkeekS AI', [
            'type' => 'button', 'class' => 'btn btn-secondary btn-sm', 'data-sx-ai-open' => '', 'aria-haspopup' => 'dialog',
        ]);
    }

    private static function assets(): void
    {
        $view = \Yii::$app->view;
        if (isset($view->params['skeeksAiPanel'])) {
            return;
        }
        $view->params['skeeksAiPanel'] = true;
        $panel = $view->renderFile(__DIR__ . '/panel.php');
        $view->on(\yii\web\View::EVENT_END_BODY, static function () use ($panel) {
            echo $panel;
        });
        $view->registerJs(Window::js(), \yii\web\View::POS_END, 'sx-ai-chat');
        $view->registerCss(Window::css(), [], 'sx-ai-panel');
    }
}
