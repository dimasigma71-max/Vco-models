.class public Lcom/vco/game/VcoChrome;
.super Landroid/webkit/WebChromeClient;

.field private ctx:Landroid/content/Context;

.method public constructor <init>(Landroid/content/Context;)V
    .locals 0
    invoke-direct {p0}, Landroid/webkit/WebChromeClient;-><init>()V
    iput-object p1, p0, Lcom/vco/game/VcoChrome;->ctx:Landroid/content/Context;
    return-void
.end method

.method public onJsAlert(Landroid/webkit/WebView;Ljava/lang/String;Ljava/lang/String;Landroid/webkit/JsResult;)Z
    .locals 3
    new-instance v0, Landroid/app/AlertDialog$Builder;
    iget-object v1, p0, Lcom/vco/game/VcoChrome;->ctx:Landroid/content/Context;
    invoke-direct {v0, v1}, Landroid/app/AlertDialog$Builder;-><init>(Landroid/content/Context;)V
    invoke-virtual {v0, p3}, Landroid/app/AlertDialog$Builder;->setMessage(Ljava/lang/CharSequence;)Landroid/app/AlertDialog$Builder;
    move-result-object v0
    const v1, 0x104000a
    new-instance v2, Lcom/vco/game/OkListener;
    invoke-direct {v2, p4}, Lcom/vco/game/OkListener;-><init>(Landroid/webkit/JsResult;)V
    invoke-virtual {v0, v1, v2}, Landroid/app/AlertDialog$Builder;->setPositiveButton(ILandroid/content/DialogInterface$OnClickListener;)Landroid/app/AlertDialog$Builder;
    move-result-object v0
    invoke-virtual {v0}, Landroid/app/AlertDialog$Builder;->show()Landroid/app/AlertDialog;
    const/4 v0, 0x1
    return v0
.end method

.method public onJsConfirm(Landroid/webkit/WebView;Ljava/lang/String;Ljava/lang/String;Landroid/webkit/JsResult;)Z
    .locals 3
    new-instance v0, Landroid/app/AlertDialog$Builder;
    iget-object v1, p0, Lcom/vco/game/VcoChrome;->ctx:Landroid/content/Context;
    invoke-direct {v0, v1}, Landroid/app/AlertDialog$Builder;-><init>(Landroid/content/Context;)V
    invoke-virtual {v0, p3}, Landroid/app/AlertDialog$Builder;->setMessage(Ljava/lang/CharSequence;)Landroid/app/AlertDialog$Builder;
    move-result-object v0
    const v1, 0x104000a
    new-instance v2, Lcom/vco/game/OkListener;
    invoke-direct {v2, p4}, Lcom/vco/game/OkListener;-><init>(Landroid/webkit/JsResult;)V
    invoke-virtual {v0, v1, v2}, Landroid/app/AlertDialog$Builder;->setPositiveButton(ILandroid/content/DialogInterface$OnClickListener;)Landroid/app/AlertDialog$Builder;
    move-result-object v0
    const v1, 0x1040000
    new-instance v2, Lcom/vco/game/CancelListener;
    invoke-direct {v2, p4}, Lcom/vco/game/CancelListener;-><init>(Landroid/webkit/JsResult;)V
    invoke-virtual {v0, v1, v2}, Landroid/app/AlertDialog$Builder;->setNegativeButton(ILandroid/content/DialogInterface$OnClickListener;)Landroid/app/AlertDialog$Builder;
    move-result-object v0
    invoke-virtual {v0}, Landroid/app/AlertDialog$Builder;->show()Landroid/app/AlertDialog;
    const/4 v0, 0x1
    return v0
.end method

.method public onJsPrompt(Landroid/webkit/WebView;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Landroid/webkit/JsPromptResult;)Z
    .locals 5
    new-instance v0, Landroid/widget/EditText;
    iget-object v1, p0, Lcom/vco/game/VcoChrome;->ctx:Landroid/content/Context;
    invoke-direct {v0, v1}, Landroid/widget/EditText;-><init>(Landroid/content/Context;)V
    if-eqz p4, :noval
    invoke-virtual {v0, p4}, Landroid/widget/EditText;->setText(Ljava/lang/CharSequence;)V
    :noval
    new-instance v1, Landroid/app/AlertDialog$Builder;
    iget-object v2, p0, Lcom/vco/game/VcoChrome;->ctx:Landroid/content/Context;
    invoke-direct {v1, v2}, Landroid/app/AlertDialog$Builder;-><init>(Landroid/content/Context;)V
    invoke-virtual {v1, p3}, Landroid/app/AlertDialog$Builder;->setMessage(Ljava/lang/CharSequence;)Landroid/app/AlertDialog$Builder;
    move-result-object v1
    invoke-virtual {v1, v0}, Landroid/app/AlertDialog$Builder;->setView(Landroid/view/View;)Landroid/app/AlertDialog$Builder;
    move-result-object v1
    const v2, 0x104000a
    new-instance v3, Lcom/vco/game/PromptOk;
    invoke-direct {v3, p5, v0}, Lcom/vco/game/PromptOk;-><init>(Landroid/webkit/JsPromptResult;Landroid/widget/EditText;)V
    invoke-virtual {v1, v2, v3}, Landroid/app/AlertDialog$Builder;->setPositiveButton(ILandroid/content/DialogInterface$OnClickListener;)Landroid/app/AlertDialog$Builder;
    move-result-object v1
    const v2, 0x1040000
    new-instance v3, Lcom/vco/game/CancelListener;
    invoke-direct {v3, p5}, Lcom/vco/game/CancelListener;-><init>(Landroid/webkit/JsResult;)V
    invoke-virtual {v1, v2, v3}, Landroid/app/AlertDialog$Builder;->setNegativeButton(ILandroid/content/DialogInterface$OnClickListener;)Landroid/app/AlertDialog$Builder;
    move-result-object v1
    invoke-virtual {v1}, Landroid/app/AlertDialog$Builder;->show()Landroid/app/AlertDialog;
    const/4 v0, 0x1
    return v0
.end method
