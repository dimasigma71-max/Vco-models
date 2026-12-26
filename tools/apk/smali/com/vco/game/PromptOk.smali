.class public Lcom/vco/game/PromptOk;
.super Ljava/lang/Object;
.implements Landroid/content/DialogInterface$OnClickListener;

.field private r:Landroid/webkit/JsPromptResult;
.field private et:Landroid/widget/EditText;

.method public constructor <init>(Landroid/webkit/JsPromptResult;Landroid/widget/EditText;)V
    .locals 0
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    iput-object p1, p0, Lcom/vco/game/PromptOk;->r:Landroid/webkit/JsPromptResult;
    iput-object p2, p0, Lcom/vco/game/PromptOk;->et:Landroid/widget/EditText;
    return-void
.end method

.method public onClick(Landroid/content/DialogInterface;I)V
    .locals 2
    iget-object v0, p0, Lcom/vco/game/PromptOk;->r:Landroid/webkit/JsPromptResult;
    if-eqz v0, :done
    iget-object v1, p0, Lcom/vco/game/PromptOk;->et:Landroid/widget/EditText;
    if-eqz v1, :empty
    invoke-virtual {v1}, Landroid/widget/EditText;->getText()Landroid/text/Editable;
    move-result-object v1
    if-eqz v1, :empty
    invoke-virtual {v1}, Ljava/lang/Object;->toString()Ljava/lang/String;
    move-result-object v1
    invoke-virtual {v0, v1}, Landroid/webkit/JsPromptResult;->confirm(Ljava/lang/String;)V
    return-void
    :empty
    const-string v1, ""
    invoke-virtual {v0, v1}, Landroid/webkit/JsPromptResult;->confirm(Ljava/lang/String;)V
    :done
    return-void
.end method
