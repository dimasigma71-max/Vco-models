.class public Lcom/vco/game/CancelListener;
.super Ljava/lang/Object;
.implements Landroid/content/DialogInterface$OnClickListener;

.field private r:Landroid/webkit/JsResult;

.method public constructor <init>(Landroid/webkit/JsResult;)V
    .locals 0
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    iput-object p1, p0, Lcom/vco/game/CancelListener;->r:Landroid/webkit/JsResult;
    return-void
.end method

.method public onClick(Landroid/content/DialogInterface;I)V
    .locals 1
    iget-object v0, p0, Lcom/vco/game/CancelListener;->r:Landroid/webkit/JsResult;
    if-eqz v0, :done
    invoke-virtual {v0}, Landroid/webkit/JsResult;->cancel()V
    :done
    return-void
.end method
