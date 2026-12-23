<?php

use skeeks\cms\ai\client\window\Window;
use skeeks\cms\ai\service\Workspace;
use skeeks\cms\widgets\formInputs\attachments\AttachmentsInputWidget;
use skeeks\cms\widgets\formInputs\richText\RichTextInputWidget;

/* @var $this yii\web\View */

// The window itself — markup, script, style — is one for employees and clients and lives in skeeks/cms-ai-client.
echo Window::html($this, [
    'attachments' => AttachmentsInputWidget::widget(['name' => 'uploads', 'maxSize' => Workspace::MAX_ATTACHMENT, 'options' => ['id' => 'sx-ai-files']]),
    'editor' => RichTextInputWidget::widget([
        'name' => 'message', 'options' => ['id' => 'sx-ai-message'],
        'preset' => 'basic', 'tools' => [], 'paragraph' => 'div', 'minHeight' => 24,
        'placeholder' => 'Напишите сообщение…', 'attachLabel' => 'Прикрепить файлом',
        'uploadUrl' => null,
    ]),
]);
