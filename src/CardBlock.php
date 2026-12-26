<?php

namespace skeeks\cms\ai;

use skeeks\cms\ai\service\ProjectLinks;
use skeeks\cms\ai\service\ProjectTargets;
use skeeks\cms\ai\service\SiteOrders;
use skeeks\cms\ai\service\Projects;
use skeeks\cms\ai\service\UnitCrm;
use skeeks\cms\assets\admin\CrmContactsAsset;
use skeeks\cms\backend\widgets\BackendSurfaceWidget;
use skeeks\cms\models\CmsDeal;
use skeeks\cms\models\CmsLead;
use skeeks\cms\widgets\admin\CrmContactBlockWidget;
use yii\helpers\Html;

/**
 * The block «SkeekS AI» of a CRM card (a company, a client, a service, a deal and any record another package made a kind of
 * links for): projects linked to the record, «Создать проект» and «Новый чат». What is shown is decided by
 * ProjectLinks::card(): a project closed to the employee is only «Проект ведёт …». The buttons open the window
 * (window.js of skeeks/cms-ai-client, `data-sx-ai-*`), which asks the service again.
 *
 * The card of a record that is a site of projects (ProjectTargets, a quick site) has the same block about its one project:
 * open it, make it or attach the site to a project that has none, a new chat in it (ProjectTargets::card()).
 */
final class CardBlock
{
    /** The whole block; empty for a record without links or an employee without the right. */
    public static function html(object $model): string
    {
        $record = ProjectTargets::ofModel($model) ?? ProjectLinks::ofModel($model);
        $rows = $record !== null ? self::rows($record) : '';
        if ($rows === '') {
            return '';
        }
        CrmContactsAsset::register(\Yii::$app->view);
        // The card of a SkeekS AI service has a block of that name already: its units.
        $title = $model instanceof CmsDeal && UnitCrm::configured() && UnitCrm::isAiDeal($model) ? 'Проекты SkeekS AI' : 'SkeekS AI';
        return BackendSurfaceWidget::widget(['title' => $title, 'titleTag' => 'h2', 'raised' => true, 'responsive' => true,
            'content' => Html::tag('div', $rows, ['class' => 'sx-contact-list', 'data-sx-ai-card' => $record])]);
    }

    /** The rows alone: the window reads them again after a change of projects. */
    public static function rows(string $record): string
    {
        if (ProjectTargets::knows($record)) {
            return self::siteRows($record);
        }
        $card = ProjectLinks::card($record);
        if ($card === null) {
            return '';
        }
        $html = '';
        foreach (['projects' => 'Проект', 'archived' => 'Проект в архиве'] as $key => $label) {
            foreach ($card[$key] as $project) {
                $html .= self::row('folder', $label, self::projectLink($project));
            }
        }
        foreach ($card['others'] as $name) {
            $html .= self::row('lock', '', Html::encode('Проект ведёт ' . $name), 'Чтобы работать в нём, попросите добавить вас в участники.');
        }
        if ($html === '') {
            $html = Html::tag('div', 'Проектов пока нет', ['class' => 'sx-contact-empty']);
        }
        return $html . self::add('Создать проект', ['data-sx-ai-create' => $record]) . self::add('Новый чат', ['data-sx-ai-chat' => $record]);
    }

    /** The block «Бриф сайта» of a deal from the talk on the site (SiteOrders::card); empty for any other deal. */
    public static function order(CmsLead $lead): string
    {
        $rows = self::orderRows($lead);
        if ($rows === '') {
            return '';
        }
        CrmContactsAsset::register(\Yii::$app->view);
        return BackendSurfaceWidget::widget(['title' => 'Бриф сайта', 'titleTag' => 'h2', 'raised' => true, 'responsive' => true,
            'content' => Html::tag('div', $rows, ['class' => 'sx-contact-list', 'data-sx-ai-card' => 'order:' . (int)$lead->id])]);
    }

    public static function orderRows(CmsLead $lead): string
    {
        $card = SiteOrders::card($lead);
        if ($card === null) {
            return '';
        }
        // Before everything else: a short brief must not look like a whole one.
        $html = !$card['missing'] ? '' : Html::tag('div', Html::tag('span', 'Бриф неполный', ['class' => 'sx-status sx-status--warning'])
            . Html::tag('p', Html::encode('Не хватает: ' . implode('; ', $card['missing']) . '.')), ['class' => 'sx-ai-order-gap']);
        if ($order = $card['order']) {
            if ($site = $order['site']) {
                $html .= self::row('globe', 'Сайт', $site['card'] ? Html::a(Html::encode($site['name']), $site['card'], ['data-pjax' => '0']) : Html::encode($site['name']), $site['status']);
            }
            $html .= $order['project'] ? self::row('folder', 'Проект сайта', self::projectLink($order['project']))
                : self::row('lock', '', Html::encode('Сайт собирает ' . $order['by']), 'Чтобы работать вместе, попросите добавить вас в участники проекта.');
        }
        $lines = '';
        foreach ($card['rows'] as $row) {
            $lines .= Html::tag('dt', Html::encode($row['title'])) . Html::tag('dd', $row['value'] === null ? Html::tag('em', 'не хватает') : nl2br(Html::encode($row['value'])) . (isset($row['note']) ? Html::tag('small', Html::encode($row['note'])) : ''));
        }
        // The rows of a site begun already are below its own: there the brief is one click away and the first thing is the work.
        $html .= Html::tag('details', Html::tag('summary', $order ? 'Бриф из разговора на сайте' : 'Что рассказал клиент') . Html::tag('dl', $lines), ['class' => 'sx-ai-order', 'open' => !$order]);
        if ($order && $order['state'] === 'done') {
            return $html . ($order['chat'] ? self::add('Открыть чат', ['data-sx-ai-talk' => $order['chat']], 'message')
                : ($order['project'] && $order['project']['state'] === Projects::ACTIVE ? self::add('Новый чат', ['data-sx-ai-new' => $order['project']['id']]) : ''));
        }
        return $html . ($card['can'] ? self::add($order ? 'Продолжить создание' : 'Собрать сайт', ['data-sx-ai-order' => $card['lead']]) : '');
    }

    private static function siteRows(string $record): string
    {
        $card = ProjectTargets::card($record);
        if ($card === null) {
            return '';
        }
        if ($project = $card['project']) {
            $open = $project['state'] === Projects::ACTIVE;
            // The deal the site is made for is one step away, not through the window.
            $deals = array_filter(ProjectLinks::rows((int)$project['id']), static fn(array $l): bool => !$l['closed'] && $l['kind'] === 'cms_lead');
            return self::row('folder', $open ? 'Проект сайта' : 'Проект сайта в архиве', self::projectLink($project), (string)$card['closed'])
                . implode('', array_map(static fn(array $l): string => self::row('handshake', 'Сделка', Html::a(Html::encode($l['name']), (string)$l['url'], ['data-pjax' => '0'])), $deals))
                . ($open ? self::add('Новый чат', ['data-sx-ai-new' => $project['id']]) : '');
        }
        if ($card['other'] !== null) {
            return self::row('lock', '', Html::encode('Проект ведёт ' . $card['other']), 'Чтобы работать в нём, попросите добавить вас в участники.');
        }
        return Html::tag('div', 'Проекта у сайта пока нет', ['class' => 'sx-contact-empty'])
            . self::add('Создать проект', ['data-sx-ai-create' => $record]) . self::add('Подключить к проекту', ['data-sx-ai-attach' => $record]);
    }

    private static function projectLink(array $project): string
    {
        return Html::a(Html::encode($project['name']), '#', ['data-pjax' => '0', 'data-sx-ai-open' => '', 'data-sx-ai-project' => $project['id'], 'aria-haspopup' => 'dialog']);
    }

    private static function row(string $icon, string $label, string $valueHtml, string $note = ''): string
    {
        return Html::tag('div', Html::tag('span', CrmContactBlockWidget::icon($icon, 16), ['class' => 'sx-contact-icon'])
            . Html::tag('div', ($label !== '' ? Html::tag('span', Html::encode($label), ['class' => 'sx-contact-label']) : '')
                . Html::tag('span', $valueHtml, ['class' => 'sx-contact-value'])
                . ($note !== '' ? Html::tag('span', Html::encode($note), ['class' => 'sx-contact-note']) : ''), ['class' => 'sx-contact-body']), ['class' => 'sx-contact-row']);
    }

    private static function add(string $label, array $options, string $icon = 'plus'): string
    {
        return Html::a(CrmContactBlockWidget::icon($icon, 16) . ' ' . Html::encode($label), '#',
            $options + ['class' => 'sx-contact-add', 'data-pjax' => '0', 'data-sx-ai-open' => '', 'aria-haspopup' => 'dialog']);
    }
}
