package br.com.gestaoculturalpro.videoeditor

import android.Manifest
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.view.View
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.MimeTypeMap
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * Atividade principal do GCP-Video Editor no Android.
 * Autor: Bruno Albertini | Gestão Cultural Pro (https://www.gestaoculturalpro.com.br)
 *
 * Recursos nativos:
 * - Tela cheia de ponta a ponta (Retrato e Paisagem) com áreas seguras e orientação
 *   expostas ao CSS (--safe-t, --safe-b, --safe-l, --safe-r, --kb, --orientation).
 * - Liberação automática de microfone, câmera e mídia protegida na WebView para
 *   narração ao vivo e captura direta.
 * - Ponte completa de permissões em tempo de execução (GcpNative) solicitando todas
 *   as permissões pendentes de uma vez e notificando o JavaScript.
 * - Recebimento de vídeos/áudios/imagens via "Abrir com" (ACTION_VIEW) e
 *   "Compartilhar" (ACTION_SEND / ACTION_SEND_MULTIPLE) direto para a linha do tempo.
 * - Salvamento nativo de vídeos/áudios exportados na Galeria (Movies/GCP-Video Editor)
 *   via MediaStore com abertura e compartilhamento direto.
 * - Atualização direta dentro do aplicativo (download + SHA-256 + FileProvider) sem
 *   desinstalar nem perder projetos.
 * - Recuperação automática em caso de queda do processo de renderização da WebView.
 */
class MainActivity : TauriActivity() {

  companion object {
    private const val REQ_PERMISSIONS = 4720
  }

  private data class ExportSession(
    val stream: OutputStream,
    val contentUri: Uri?,
    val legacyFile: File?,
    val displayPath: String,
    val mimeType: String,
    var bytesWritten: Long = 0L
  )

  private var webView: WebView? = null
  private var lastInsetsJs: String = ""
  private var permissionsDialogOpen: Boolean = false
  private var pendingApk: File? = null
  private val pendingFiles = mutableListOf<String>()
  private val pendingFilesLock = Any()
  private val exportSessions = ConcurrentHashMap<String, ExportSession>()

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    // Tela cheia de ponta a ponta (inclusive sobre o entalhe em modo paisagem)
    WindowCompat.setDecorFitsSystemWindows(window, false)
    @Suppress("DEPRECATION")
    window.statusBarColor = Color.TRANSPARENT
    @Suppress("DEPRECATION")
    window.navigationBarColor = Color.TRANSPARENT
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val lp = window.attributes
      lp.layoutInDisplayCutoutMode =
        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
      window.attributes = lp
    }

    // Ícones claros por padrão (interface escura de estúdio)
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = false
      isAppearanceLightNavigationBars = false
    }

    // A interface nunca fica sob a barra de status, o entalhe (câmera) ou a barra de navegação:
    // o conteúdo recebe o recuo nativo das áreas do sistema, que ficam pintadas com a cor do app.
    val root = findViewById<View>(android.R.id.content)
    root.setBackgroundColor(Color.parseColor("#0e101c"))
    ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
      updateInsetsScript(insets)
      pushInsets()
      WindowInsetsCompat.CONSUMED
    }

    // Processa arquivos recebidos via "Abrir com" ou "Compartilhar" na abertura do app
    handleIncomingIntent(intent)
  }

  @Deprecated("Handled by the editor so an unsaved project can be saved before leaving.")
  override fun onBackPressed() {
    val editor = webView
    if (editor == null) {
      super.onBackPressed()
    } else {
      editor.evaluateJavascript("window.dispatchEvent(new Event('gcp-editor-close-requested'))", null)
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handleIncomingIntent(intent)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    val orient = orientationName(newConfig.orientation)
    val root = findViewById<View>(android.R.id.content)
    ViewCompat.requestApplyInsets(root)
    val js = "(function(r){" +
      "r.style.setProperty('--orientation','$orient');" +
      "r.classList.toggle('orientation-landscape',${orient == "landscape"});" +
      "r.classList.toggle('orientation-portrait',${orient == "portrait"});" +
      "if(typeof window.__gcpOrientationChanged==='function'){window.__gcpOrientationChanged('$orient');}" +
      "window.dispatchEvent(new CustomEvent('gcp-orientation-changed',{detail:'$orient'}));" +
      "})(document.documentElement)"
    webView?.post { webView?.evaluateJavascript(js, null) }
    webView?.postDelayed({ pushInsets() }, 180)
  }

  private fun orientationName(o: Int = resources.configuration.orientation): String =
    if (o == Configuration.ORIENTATION_LANDSCAPE) "landscape" else "portrait"

  private fun updateInsetsScript(insets: WindowInsetsCompat) {
    val d = resources.displayMetrics.density.coerceAtLeast(1f)
    val bars = insets.getInsets(
      WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
    )
    val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
    fun px(v: Int) = "${(v / d).toInt()}px"
    val kb = maxOf(0, ime.bottom - bars.bottom)
    val orient = orientationName()
    // O recuo já é aplicado nativamente; o CSS recebe zero para não somar duas vezes.
    lastInsetsJs = "(function(r){var s=r.style;" +
      "s.setProperty('--safe-t','0px');" +
      "s.setProperty('--safe-b','0px');" +
      "s.setProperty('--safe-l','0px');" +
      "s.setProperty('--safe-r','0px');" +
      "s.setProperty('--sys-t','${px(bars.top)}');" +
      "s.setProperty('--kb','0px');" +
      "s.setProperty('--orientation','$orient');" +
      "r.classList.toggle('kb-open',${kb > 0});" +
      "r.classList.toggle('orientation-landscape',${orient == "landscape"});" +
      "r.classList.toggle('orientation-portrait',${orient == "portrait"});" +
      "r.classList.add('native-insets');" +
      "})(document.documentElement)"
  }

  override fun onWebViewCreate(webView: WebView) {
    this.webView = webView
    webView.settings.apply {
      textZoom = 100
      mediaPlaybackRequiresUserGesture = false
      domStorageEnabled = true
      allowFileAccess = true
      allowContentAccess = true
    }

    webView.addJavascriptInterface(object {
      @JavascriptInterface
      fun exitEditor() {
        runOnUiThread { finish() }
      }

      @JavascriptInterface
      fun setLightBars(light: Boolean) {
        runOnUiThread {
          val c = WindowCompat.getInsetsController(window, window.decorView)
          c.isAppearanceLightStatusBars = light
          c.isAppearanceLightNavigationBars = light
        }
      }

      /** Tela cheia imersiva (prévia em tela cheia): esconde barras de status e navegação. */
      @JavascriptInterface
      fun setImmersive(on: Boolean) {
        runOnUiThread {
          val c = WindowCompat.getInsetsController(window, window.decorView)
          if (on) {
            c.systemBarsBehavior =
              androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            c.hide(WindowInsetsCompat.Type.systemBars())
          } else {
            c.show(WindowInsetsCompat.Type.systemBars())
          }
          ViewCompat.requestApplyInsets(findViewById<View>(android.R.id.content))
        }
      }

      @JavascriptInterface
      fun orientation(): String = orientationName()

      /** Retorna "granted" ou "denied" para o recurso consultado. */
      @JavascriptInterface
      fun permission(name: String): String =
        if (isPermissionNameGranted(name)) "granted" else "denied"

      /** Solicita de uma só vez todas as permissões de execução pendentes. */
      @JavascriptInterface
      fun requestPermissions() {
        runOnUiThread {
          val need = missingPermissions()
          if (need.isEmpty()) {
            notifyPermissionsUpdated()
            return@runOnUiThread
          }
          if (permissionsDialogOpen) return@runOnUiThread
          permissionsDialogOpen = true
          ActivityCompat.requestPermissions(
            this@MainActivity,
            need.toTypedArray(),
            REQ_PERMISSIONS
          )
        }
      }

      @JavascriptInterface
      fun allGranted(): Boolean = missingPermissions().isEmpty()

      @JavascriptInterface
      fun permissionsPending(): Boolean = permissionsDialogOpen

      @JavascriptInterface
      fun openAppSettings() {
        runOnUiThread {
          val i = Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:$packageName")
          ).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          startActivity(i)
        }
      }

      /** Devolve e limpa a fila de arquivos recebidos via ACTION_VIEW / ACTION_SEND (JSON array). */
      @JavascriptInterface
      fun takePendingFiles(): String {
        val snapshot = synchronized(pendingFilesLock) {
          val copy = pendingFiles.toList()
          pendingFiles.clear()
          copy
        }
        return JSONArray(snapshot).toString()
      }

      /** Atualização direta do APK: baixa, confere SHA-256 e instala por cima sem desinstalar. */
      @JavascriptInterface
      fun updateApk(url: String, sha256: String) {
        downloadAndInstallApk(url, sha256)
      }

      @JavascriptInterface
      fun canInstallUpdates(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls()

      @JavascriptInterface
      fun getVersion(): String {
        return try {
          val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            packageManager.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0))
          } else {
            @Suppress("DEPRECATION")
            packageManager.getPackageInfo(packageName, 0)
          }
          info.versionName ?: ""
        } catch (_: Exception) {
          ""
        }
      }

      /** Inicia salvamento nativo em blocos na Galeria / Movies/GCP-Video Editor. */
      @JavascriptInterface
      fun beginExportFile(fileName: String, mimeType: String): String =
        beginNativeExport(fileName, mimeType)

      /** Grava bloco base64 no arquivo exportado aberto. */
      @JavascriptInterface
      fun appendExportChunk(sessionId: String, base64Chunk: String): Boolean =
        appendNativeExportChunk(sessionId, base64Chunk)

      /** Finaliza e publica o vídeo/áudio na Galeria e devolve JSON com uri e caminho visível. */
      @JavascriptInterface
      fun finishExportFile(sessionId: String): String =
        finishNativeExport(sessionId)

      /** Cancela e limpa um salvamento interrompido. */
      @JavascriptInterface
      fun abortExportFile(sessionId: String) {
        abortNativeExport(sessionId)
      }

      /** Abre o vídeo/áudio exportado diretamente no reprodutor/galeria do Android. */
      @JavascriptInterface
      fun openExportedFile(uriString: String, mimeType: String): Boolean =
        launchMediaIntent(uriString, mimeType, share = false)

      /** Abre a folha nativa de compartilhamento (WhatsApp, Instagram, Drive etc.). */
      @JavascriptInterface
      fun shareExportedFile(uriString: String, mimeType: String): Boolean =
        launchMediaIntent(uriString, mimeType, share = true)
    }, "GcpNative")

    // Envolve os clientes da WebView (áudio/câmera/mídia protegida + proteção contra crash)
    webView.post {
      wrapWebChromeClient(webView)
      guardRenderer(webView)
    }

    // Reaplica áreas seguras e despacha arquivos pendentes conforme a SPA termina de montar
    for (delay in longArrayOf(300, 1200, 3000)) {
      webView.postDelayed({
        pushInsets()
        notifyPendingFilesIfReady()
      }, delay)
    }
  }

  // ------------------------------------------------------------------ WebView Clients

  private fun wrapWebChromeClient(wv: WebView) {
    val orig: WebChromeClient? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      wv.webChromeClient
    } else {
      null
    }
    if (orig != null && orig.javaClass.name.contains("GcpChromeClient")) return

    wv.webChromeClient = object : WebChromeClient() {
      override fun onPermissionRequest(request: PermissionRequest) {
        val allowed = request.resources.filter { res ->
          res == PermissionRequest.RESOURCE_AUDIO_CAPTURE ||
            res == PermissionRequest.RESOURCE_VIDEO_CAPTURE ||
            res == PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID
        }.toTypedArray()

        if (allowed.isNotEmpty()) {
          runOnUiThread {
            try {
              request.grant(allowed)
            } catch (_: Exception) {
              request.deny()
            }
          }
        } else if (orig != null) {
          orig.onPermissionRequest(request)
        } else {
          request.deny()
        }
      }

      override fun onPermissionRequestCanceled(request: PermissionRequest) {
        orig?.onPermissionRequestCanceled(request)
      }

      override fun onShowFileChooser(
        webView: WebView,
        filePathCallback: ValueCallback<Array<Uri>>,
        fileChooserParams: FileChooserParams
      ): Boolean {
        return orig?.onShowFileChooser(webView, filePathCallback, fileChooserParams)
          ?: super.onShowFileChooser(webView, filePathCallback, fileChooserParams)
      }

      override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
        return orig?.onConsoleMessage(consoleMessage) ?: super.onConsoleMessage(consoleMessage)
      }

      override fun onJsAlert(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
        return orig?.onJsAlert(view, url, message, result) ?: super.onJsAlert(view, url, message, result)
      }

      override fun onJsConfirm(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
        return orig?.onJsConfirm(view, url, message, result) ?: super.onJsConfirm(view, url, message, result)
      }

      override fun onJsPrompt(
        view: WebView?,
        url: String?,
        message: String?,
        defaultValue: String?,
        result: JsPromptResult?
      ): Boolean {
        return orig?.onJsPrompt(view, url, message, defaultValue, result)
          ?: super.onJsPrompt(view, url, message, defaultValue, result)
      }

      override fun onProgressChanged(view: WebView?, newProgress: Int) {
        orig?.onProgressChanged(view, newProgress) ?: super.onProgressChanged(view, newProgress)
      }

      override fun onReceivedTitle(view: WebView?, title: String?) {
        orig?.onReceivedTitle(view, title) ?: super.onReceivedTitle(view, title)
      }

      override fun onGeolocationPermissionsShowPrompt(
        origin: String?,
        callback: GeolocationPermissions.Callback?
      ) {
        orig?.onGeolocationPermissionsShowPrompt(origin, callback)
          ?: super.onGeolocationPermissionsShowPrompt(origin, callback)
      }

      override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
        orig?.onShowCustomView(view, callback) ?: super.onShowCustomView(view, callback)
      }

      override fun onHideCustomView() {
        orig?.onHideCustomView() ?: super.onHideCustomView()
      }

      override fun getDefaultVideoPoster(): Bitmap? {
        return orig?.defaultVideoPoster ?: super.getDefaultVideoPoster()
      }
    }
  }

  private fun guardRenderer(wv: WebView) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val orig = wv.webViewClient
    if (orig.javaClass.name.contains("GcpGuardedClient")) return

    wv.webViewClient = object : WebViewClient() {
      override fun shouldInterceptRequest(
        view: WebView,
        request: WebResourceRequest
      ): WebResourceResponse? = orig.shouldInterceptRequest(view, request)

      override fun shouldOverrideUrlLoading(
        view: WebView,
        request: WebResourceRequest
      ): Boolean = orig.shouldOverrideUrlLoading(view, request)

      override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) =
        orig.onPageStarted(view, url, favicon)

      override fun onPageFinished(view: WebView, url: String) {
        orig.onPageFinished(view, url)
        pushInsets()
        notifyPendingFilesIfReady()
      }

      override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) =
        orig.doUpdateVisitedHistory(view, url, isReload)

      override fun onReceivedError(
        view: WebView,
        request: WebResourceRequest,
        error: WebResourceError
      ) = orig.onReceivedError(view, request, error)

      override fun onRenderProcessGone(
        view: WebView,
        detail: RenderProcessGoneDetail
      ): Boolean {
        // Projeto salvo automaticamente; reinicia a atividade de forma limpa
        packageManager.getLaunchIntentForPackage(packageName)?.let {
          it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
          startActivity(it)
        }
        finishAffinity()
        Runtime.getRuntime().exit(0)
        return true
      }
    }
  }

  // ------------------------------------------------------------------ Permissões

  private fun wantedPermissions(): List<String> {
    val list = mutableListOf(
      Manifest.permission.RECORD_AUDIO,
      Manifest.permission.CAMERA
    )
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      list.add(Manifest.permission.POST_NOTIFICATIONS)
      list.add(Manifest.permission.READ_MEDIA_VIDEO)
      list.add(Manifest.permission.READ_MEDIA_AUDIO)
      list.add(Manifest.permission.READ_MEDIA_IMAGES)
    } else {
      list.add(Manifest.permission.READ_EXTERNAL_STORAGE)
    }
    return list
  }

  private fun isGranted(permission: String?): Boolean =
    permission == null ||
      ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

  private fun isPermissionNameGranted(name: String): Boolean {
    return when (name.lowercase()) {
      "mic", "microphone", "audio", "record_audio" ->
        isGranted(Manifest.permission.RECORD_AUDIO)
      "camera" ->
        isGranted(Manifest.permission.CAMERA)
      "notify", "notification", "notifications", "post_notifications" ->
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          isGranted(Manifest.permission.POST_NOTIFICATIONS)
        } else {
          true
        }
      "video", "media_video", "read_media_video" ->
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          isGranted(Manifest.permission.READ_MEDIA_VIDEO)
        } else {
          isGranted(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
      "media_audio", "read_media_audio" ->
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          isGranted(Manifest.permission.READ_MEDIA_AUDIO)
        } else {
          isGranted(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
      "images", "image", "media_images", "read_media_images" ->
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          isGranted(Manifest.permission.READ_MEDIA_IMAGES)
        } else {
          isGranted(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
      "media", "storage", "files", "read_external_storage" ->
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          isGranted(Manifest.permission.READ_MEDIA_VIDEO) &&
            isGranted(Manifest.permission.READ_MEDIA_AUDIO) &&
            isGranted(Manifest.permission.READ_MEDIA_IMAGES)
        } else {
          isGranted(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
      else ->
        if (name.startsWith("android.permission.")) isGranted(name) else false
    }
  }

  private fun missingPermissions(): List<String> =
    wantedPermissions().filter { !isGranted(it) }

  private fun buildPermissionsSnapshotJson(): String {
    val obj = JSONObject()
    obj.put("mic", isPermissionNameGranted("mic"))
    obj.put("camera", isPermissionNameGranted("camera"))
    obj.put("notify", isPermissionNameGranted("notify"))
    obj.put("video", isPermissionNameGranted("video"))
    obj.put("media_audio", isPermissionNameGranted("media_audio"))
    obj.put("images", isPermissionNameGranted("images"))
    obj.put("storage", isPermissionNameGranted("storage"))
    obj.put("allGranted", missingPermissions().isEmpty())
    return obj.toString()
  }

  private fun notifyPermissionsUpdated() {
    val wv = webView ?: return
    val payload = buildPermissionsSnapshotJson()
    val js = "(function(p){" +
      "if(typeof window.__gcpPermissionsUpdated==='function'){window.__gcpPermissionsUpdated(p);}" +
      "window.dispatchEvent(new CustomEvent('gcp-permissions-updated',{detail:p}));" +
      "})($payload)"
    wv.post { wv.evaluateJavascript(js, null) }
  }

  override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<out String>,
    grantResults: IntArray
  ) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode == REQ_PERMISSIONS) {
      permissionsDialogOpen = false
      notifyPermissionsUpdated()
    }
  }

  // ------------------------------------------------------------------ Intents (Abrir / Compartilhar)

  private fun handleIncomingIntent(intent: Intent?) {
    if (intent == null) return
    val action = intent.action ?: return
    val uris = mutableListOf<Uri>()

    when (action) {
      Intent.ACTION_VIEW -> {
        intent.data?.let { uris.add(it) }
      }
      Intent.ACTION_SEND -> {
        extractStreamUri(intent)?.let { uris.add(it) }
      }
      Intent.ACTION_SEND_MULTIPLE -> {
        uris.addAll(extractMultipleStreamUris(intent))
      }
    }

    if (uris.isEmpty()) return

    Thread {
      val resolved = mutableListOf<String>()
      for (uri in uris) {
        resolveUriToLocalFile(uri)?.let { resolved.add(it) }
      }
      if (resolved.isNotEmpty()) {
        synchronized(pendingFilesLock) {
          pendingFiles.addAll(resolved)
        }
        notifyPendingFilesIfReady()
      }
    }.start()
  }

  @Suppress("DEPRECATION")
  private fun extractStreamUri(intent: Intent): Uri? {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    } else {
      intent.getParcelableExtra(Intent.EXTRA_STREAM)
    }
  }

  @Suppress("DEPRECATION")
  private fun extractMultipleStreamUris(intent: Intent): List<Uri> {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) ?: emptyList()
    } else {
      intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM) ?: emptyList()
    }
  }

  private fun resolveUriToLocalFile(uri: Uri): String? {
    try {
      if (uri.scheme == "file") {
        val path = uri.path
        if (!path.isNullOrBlank() && File(path).exists()) return path
      }
      val dir = File(cacheDir, "shared_media").apply { mkdirs() }
      val displayName = queryDisplayName(uri)
      val extFromName = displayName?.substringAfterLast('.', "")?.lowercase().orEmpty()
      val mimeType = contentResolver.getType(uri)
      val extFromMime = mimeType?.let {
        MimeTypeMap.getSingleton().getExtensionFromMimeType(it)
      }.orEmpty()
      val ext = when {
        extFromName.isNotBlank() && extFromName.length <= 6 -> extFromName
        extFromMime.isNotBlank() -> extFromMime
        else -> "mp4"
      }
      val baseName = (displayName ?: "media_${System.currentTimeMillis()}.$ext")
        .replace(Regex("[^a-zA-Z0-9._-]"), "_")
      val finalName = if (baseName.contains('.')) baseName else "$baseName.$ext"
      val outFile = File(dir, "${System.currentTimeMillis()}_$finalName")

      contentResolver.openInputStream(uri)?.use { input ->
        outFile.outputStream().use { output ->
          val buf = ByteArray(64 * 1024)
          while (true) {
            val n = input.read(buf)
            if (n < 0) break
            output.write(buf, 0, n)
          }
        }
      } ?: return null

      return outFile.absolutePath
    } catch (_: Exception) {
      return null
    }
  }

  private fun queryDisplayName(uri: Uri): String? {
    return try {
      contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
        ?.use { cursor ->
          if (cursor.moveToFirst()) {
            val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (idx >= 0) cursor.getString(idx) else null
          } else {
            null
          }
        }
    } catch (_: Exception) {
      null
    }
  }

  private fun notifyPendingFilesIfReady() {
    val wv = webView ?: return
    val hasPending = synchronized(pendingFilesLock) { pendingFiles.isNotEmpty() }
    if (!hasPending) return
    val js = "(function(){" +
      "if(typeof window.__gcpOpenFiles==='function' && window.GcpNative){" +
      "  try{" +
      "    var files=JSON.parse(window.GcpNative.takePendingFiles());" +
      "    if(files && files.length){" +
      "      window.__gcpOpenFiles(files);" +
      "      window.dispatchEvent(new CustomEvent('gcp-open-files',{detail:files}));" +
      "    }" +
      "  }catch(e){}" +
      "}" +
      "})()"
    wv.post { wv.evaluateJavascript(js, null) }
  }

  // ------------------------------------------------------------------ Atualização direta APK

  private fun emitUpdateEvent(state: String, received: Long = 0, total: Long = 0, error: String = "") {
    val wv = webView ?: return
    val payload = JSONObject().apply {
      put("state", state)
      put("received", received)
      put("total", total)
      put("error", error.take(240))
    }.toString()
    val js = "(function(ev){" +
      "if(typeof window.__gcpUpdate==='function'){window.__gcpUpdate(ev);}" +
      "window.dispatchEvent(new CustomEvent('gcp-update',{detail:ev}));" +
      "})($payload)"
    wv.post { wv.evaluateJavascript(js, null) }
  }

  private fun downloadAndInstallApk(url: String, sha256: String) {
    Thread {
      try {
        emitUpdateEvent("downloading", 0, 0)
        val dir = File(cacheDir, "update").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val apk = File(dir, "GCP-Video-Editor-update.apk")

        var currentUrl = url
        var conn = URL(currentUrl).openConnection() as HttpURLConnection
        conn.setRequestProperty("User-Agent", "GCP-Video-Editor-Android-Updater")
        conn.connectTimeout = 20_000
        conn.readTimeout = 60_000
        var hops = 0
        while (conn.responseCode in 300..399 && hops++ < 6) {
          val next = conn.getHeaderField("Location") ?: break
          conn.disconnect()
          currentUrl = URL(URL(currentUrl), next).toString()
          conn = URL(currentUrl).openConnection() as HttpURLConnection
          conn.setRequestProperty("User-Agent", "GCP-Video-Editor-Android-Updater")
        }
        if (conn.responseCode != 200) {
          throw Exception("HTTP ${conn.responseCode}")
        }

        val total = conn.contentLengthLong
        val md = MessageDigest.getInstance("SHA-256")
        var received = 0L
        var lastTick = 0L

        conn.inputStream.use { input ->
          apk.outputStream().use { output ->
            val buf = ByteArray(64 * 1024)
            while (true) {
              val n = input.read(buf)
              if (n < 0) break
              output.write(buf, 0, n)
              md.update(buf, 0, n)
              received += n
              val now = System.currentTimeMillis()
              if (now - lastTick > 220) {
                lastTick = now
                emitUpdateEvent("progress", received, total)
              }
            }
          }
        }
        conn.disconnect()

        val computed = md.digest().joinToString("") { "%02x".format(it) }
        var expectedRaw = sha256.trim()
        if (expectedRaw.startsWith("http://", ignoreCase = true) ||
          expectedRaw.startsWith("https://", ignoreCase = true)
        ) {
          var shaConn = URL(expectedRaw).openConnection() as HttpURLConnection
          shaConn.setRequestProperty("User-Agent", "GCP-Video-Editor-Android-Updater")
          shaConn.connectTimeout = 15_000
          shaConn.readTimeout = 20_000
          var shaHops = 0
          while (shaConn.responseCode in 300..399 && shaHops++ < 6) {
            val loc = shaConn.getHeaderField("Location") ?: break
            shaConn.disconnect()
            expectedRaw = URL(URL(expectedRaw), loc).toString()
            shaConn = URL(expectedRaw).openConnection() as HttpURLConnection
            shaConn.setRequestProperty("User-Agent", "GCP-Video-Editor-Android-Updater")
          }
          expectedRaw = if (shaConn.responseCode == 200) {
            shaConn.inputStream.bufferedReader().use { it.readText() }.trim()
          } else {
            ""
          }
          shaConn.disconnect()
        }
        val expected = expectedRaw.split(Regex("\\s+")).firstOrNull().orEmpty()
        if (expected.length == 64 && !computed.equals(expected, ignoreCase = true)) {
          apk.delete()
          throw Exception("SHA-256 não confere")
        }

        emitUpdateEvent("downloaded", received, total)
        runOnUiThread { openApkInstaller(apk) }
      } catch (e: Exception) {
        emitUpdateEvent("error", error = e.message ?: e.toString())
      }
    }.start()
  }

  // ------------------------------------------------------------------ Native MediaStore Export

  private fun sanitizeExportName(raw: String, fallbackExt: String): String {
    val clean = raw.trim().replace(Regex("[^A-Za-z0-9._-]"), "_")
    if (clean.isNotEmpty() && clean.contains('.')) return clean
    val base = if (clean.isNotEmpty()) clean else "gcp_video_${System.currentTimeMillis()}"
    return "$base.$fallbackExt"
  }

  private fun beginNativeExport(fileName: String, rawMime: String): String {
    val res = JSONObject()
    return try {
      val mime = rawMime.substringBefore(';').trim().ifEmpty { "video/mp4" }
      val isAudio = mime.startsWith("audio/")
      val isVideo = mime.startsWith("video/")
      val defaultExt = when {
        mime.contains("webm") -> "webm"
        mime.contains("mp4") -> "mp4"
        mime.contains("mpeg") || mime.contains("mp3") -> "mp3"
        mime.contains("wav") -> "wav"
        mime.contains("gif") -> "gif"
        mime == "application/json" -> "gcpvid"
        else -> if (isAudio) "mp3" else "mp4"
      }
      val safeName = sanitizeExportName(fileName, defaultExt)
      val folderName = "GCP-Video Editor"
      val sessionId = UUID.randomUUID().toString()

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val relativeDir = when {
          isVideo -> "${Environment.DIRECTORY_MOVIES}/$folderName"
          isAudio -> "${Environment.DIRECTORY_MUSIC}/$folderName"
          else -> "${Environment.DIRECTORY_DOWNLOADS}/$folderName"
        }
        val collection = when {
          isVideo -> MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
          isAudio -> MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
          else -> MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        }
        val values = ContentValues().apply {
          put(MediaStore.MediaColumns.DISPLAY_NAME, safeName)
          put(MediaStore.MediaColumns.MIME_TYPE, mime)
          put(MediaStore.MediaColumns.RELATIVE_PATH, relativeDir)
          put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = contentResolver.insert(collection, values)
          ?: throw Exception("Não foi possível criar arquivo na Galeria/Movies")
        val stream = contentResolver.openOutputStream(uri, "w")
          ?: throw Exception("Não foi possível abrir fluxo de escrita")
        val displayPath = "$relativeDir/$safeName"
        exportSessions[sessionId] = ExportSession(stream, uri, null, displayPath, mime)
        res.put("ok", true)
        res.put("sessionId", sessionId)
        res.put("displayPath", displayPath)
        res.put("uri", uri.toString())
      } else {
        @Suppress("DEPRECATION")
        val parent = Environment.getExternalStoragePublicDirectory(
          when {
            isVideo -> Environment.DIRECTORY_MOVIES
            isAudio -> Environment.DIRECTORY_MUSIC
            else -> Environment.DIRECTORY_DOWNLOADS
          }
        )
        val outDir = File(parent, folderName).apply { mkdirs() }
        val target = if (outDir.canWrite()) {
          File(outDir, safeName)
        } else {
          val fallbackDir = File(getExternalFilesDir(Environment.DIRECTORY_MOVIES) ?: filesDir, folderName)
          fallbackDir.mkdirs()
          File(fallbackDir, safeName)
        }
        val stream = target.outputStream()
        val displayPath = target.absolutePath
        exportSessions[sessionId] = ExportSession(stream, null, target, displayPath, mime)
        res.put("ok", true)
        res.put("sessionId", sessionId)
        res.put("displayPath", displayPath)
      }
      res.toString()
    } catch (e: Exception) {
      res.put("ok", false)
      res.put("error", e.message ?: e.toString())
      res.toString()
    }
  }

  private fun appendNativeExportChunk(sessionId: String, base64Chunk: String): Boolean {
    val session = exportSessions[sessionId] ?: return false
    return try {
      val bytes = Base64.decode(base64Chunk, Base64.DEFAULT)
      session.stream.write(bytes)
      session.bytesWritten += bytes.size
      true
    } catch (_: Exception) {
      false
    }
  }

  private fun finishNativeExport(sessionId: String): String {
    val res = JSONObject()
    val session = exportSessions.remove(sessionId)
    if (session == null) {
      res.put("ok", false)
      res.put("error", "Sessão de exportação não encontrada")
      return res.toString()
    }
    return try {
      session.stream.flush()
      session.stream.close()
      var uriStr = session.contentUri?.toString() ?: ""
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && session.contentUri != null) {
        val values = ContentValues().apply {
          put(MediaStore.MediaColumns.IS_PENDING, 0)
        }
        contentResolver.update(session.contentUri, values, null, null)
      } else if (session.legacyFile != null) {
        MediaScannerConnection.scanFile(
          this,
          arrayOf(session.legacyFile.absolutePath),
          arrayOf(session.mimeType),
          null
        )
        uriStr = try {
          FileProvider.getUriForFile(this, "$packageName.fileprovider", session.legacyFile).toString()
        } catch (_: Exception) {
          Uri.fromFile(session.legacyFile).toString()
        }
      }
      res.put("ok", true)
      res.put("displayPath", session.displayPath)
      res.put("uri", uriStr)
      res.put("bytes", session.bytesWritten)
      res.toString()
    } catch (e: Exception) {
      res.put("ok", false)
      res.put("error", e.message ?: e.toString())
      res.toString()
    }
  }

  private fun abortNativeExport(sessionId: String) {
    val session = exportSessions.remove(sessionId) ?: return
    try {
      session.stream.close()
    } catch (_: Exception) {
    }
    try {
      if (session.contentUri != null) {
        contentResolver.delete(session.contentUri, null, null)
      }
      session.legacyFile?.delete()
    } catch (_: Exception) {
    }
  }

  private fun launchMediaIntent(uriString: String, rawMime: String, share: Boolean): Boolean {
    if (uriString.isBlank()) return false
    return try {
      val uri = Uri.parse(uriString)
      val mime = rawMime.substringBefore(';').trim().ifEmpty { "video/*" }
      runOnUiThread {
        try {
          val intent = if (share) {
            Intent.createChooser(
              Intent(Intent.ACTION_SEND).apply {
                type = mime
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
              },
              "Compartilhar vídeo exportado"
            )
          } else {
            Intent(Intent.ACTION_VIEW).apply {
              setDataAndType(uri, mime)
              addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
          }
          intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          startActivity(intent)
        } catch (_: Exception) {
        }
      }
      true
    } catch (_: Exception) {
      false
    }
  }

  private fun openApkInstaller(apk: File) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
      !packageManager.canRequestPackageInstalls()
    ) {
      pendingApk = apk
      emitUpdateEvent("permission")
      val settingsIntent = Intent(
        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:$packageName")
      )
      startActivity(settingsIntent)
      return
    }
    val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", apk)
    val installIntent = Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(uri, "application/vnd.android.package-archive")
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    emitUpdateEvent("installing")
    startActivity(installIntent)
  }

  override fun onResume() {
    super.onResume()
    pushInsets()
    val apk = pendingApk ?: return
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
      packageManager.canRequestPackageInstalls()
    ) {
      pendingApk = null
      if (apk.exists()) openApkInstaller(apk)
    }
  }

  private fun pushInsets() {
    val wv = webView ?: return
    if (lastInsetsJs.isNotEmpty()) {
      wv.post { wv.evaluateJavascript(lastInsetsJs, null) }
    }
  }
}
