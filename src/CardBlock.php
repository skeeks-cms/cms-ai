<?php

namespace skeeks\cms\ai;

use skeeks\cms\ai\service\ProjectLinks;
use skeeks\cms\ai\service\UnitCrm;
use skeeks\cms\assets\admin\CrmContactsAsset;
use skeeks\cms\backend\widgets\BackendSurfaceWidget;
use skeeks\cms\models\CmsDeal;
use skeeks\cms\widgets\admin\CrmContactBlockWidget;
use yii\helpers\Html;

/**
 * The block «SkeekS AI» of a CRM card (a company, a client, a service, a deal and any record another package made a kind of
 * links for): projects linked to the record, «Создать проект» and «Новый чат». What is shown is decided by
 * ProjectLinks::card(): a project closed to the employee is only «Проект ведёт …». The buttons open the window
 * (chat.js, `data-sx-ai-*`), which asks the service again.
 */
final class CardBlock
{
    /** The whole block; empty for a record without links or an employee without the right. */
    public static function html(object $model): string
    {
        $record = ProjectLinks::ofModel($model);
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
        $card = ProjectLinks::card($record);
        if ($card === null) {
            return '';
        }
        $html = '';
        foreach (['projects' => 'Проект', 'archived' => 'Проект в архиве'] as $key => $label) {
            foreach ($card[$key] as $project) {
                $html .= self::row('folder', $label, Html::a(Html::encode($project['name']), '#', ['data-pjax' => '0', 'data-sx-ai-open' => '', 'data-sx-ai-project' => $project['id'], 'aria-haspopup' => 'dialog']));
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

    private static function row(string $icon, string $label, string $valueHtml, string $note = ''): string
    {
        return Html::tag('div', Html::tag('span', CrmContactBlockWidget::icon($icon, 16), ['class' => 'sx-contact-icon'])
            . Html::tag('div', ($label !== '' ? Html::tag('span', Html::encode($label), ['class' => 'sx-contact-label']) : '')
                . Html::tag('span', $valueHtml, ['class' => 'sx-contact-value'])
                . ($note !== '' ? Html::tag('span', Html::encode($note), ['class' => 'sx-contact-note']) : ''), ['class' => 'sx-contact-body']), ['class' => 'sx-contact-row']);
    }

    private static function add(string $label, array $options): string
    {
        return Html::a(CrmContactBlockWidget::icon('plus', 16) . ' ' . Html::encode($label), '#',
            $options + ['class' => 'sx-contact-add', 'data-pjax' => '0', 'data-sx-ai-open' => '', 'aria-haspopup' => 'dialog']);
    }
}
