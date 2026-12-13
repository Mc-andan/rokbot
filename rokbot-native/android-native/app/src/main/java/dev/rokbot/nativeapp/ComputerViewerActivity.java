package dev.rokbot.nativeapp;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.TextUtils;
import android.text.style.ForegroundColorSpan;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * Full-screen dark Cloud Computer Workstation (ForeverBox / noVNC Desktop) viewer
 * with embedded loopback HTTP + WebSocket proxy, Watch <-> Take Control toggle,
 * virtual keyboard + quick keys, X11 clipboard sync, Fit <-> 1:1 toggle, and orientation switch.
 */
public class ComputerViewerActivity extends Activity {
    public static final String EXTRA_AGENT_ID = "agentId";
    public static final String EXTRA_AGENT_NAME = "agentName";
    public static final String EXTRA_INTERACTIVE = "interactive";

    private static final int COLOR_BG_ROOT = 0xFF0B1120;
    private static final int COLOR_BG_BAR = 0xFF111827;
    private static final int COLOR_BG_SURFACE = 0xFF1E293B;
    private static final int COLOR_BORDER = 0xFF334155;
    private static final int COLOR_TEXT_PRIMARY = 0xFFF8FAFC;
    private static final int COLOR_TEXT_SECONDARY = 0xFF94A3B8;
    private static final int COLOR_ACCENT_BLUE = 0xFF2563EB;
    private static final int COLOR_ACCENT_BLUE_LIGHT = 0xFF60A5FA;
    private static final int COLOR_ACCENT_GREEN = 0xFF22C55E;
    private static final int COLOR_ACCENT_AMBER = 0xFFF59E0B;
    private static final int COLOR_ACCENT_RED = 0xFFEF4444;

    private static final Pattern SECURE_ATTR_PATTERN = Pattern.compile(";\\s*secure\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern DOMAIN_ATTR_PATTERN = Pattern.compile(";\\s*domain=[^;]*", Pattern.CASE_INSENSITIVE);
    private static final Pattern VNC_STATIC_SUFFIX_PATTERN = Pattern.compile(
            "^/(?:[A-Za-z0-9_.@-]+/)*(?:[A-Za-z0-9_.@-]+\\.(?:js|mjs|css|html|json|svg|png|gif|jpg|jpeg|webp|ico|woff2?|ttf|otf|mp3|ogg|oga|wav|map))?$",
            Pattern.CASE_INSENSITIVE
    );

    private static final String PREFS_VNC = "rokbot_vnc_prefs";
    private static final String KEY_POINTER_MODE = "rokbot.vncPointerMode";
    private static final long DOCK_AUTO_HIDE_MS = 5500L;

    private String mAgentId;
    private String mAgentName;
    private boolean mInteractive = false;
    private String mResizeMode = "scale";
    private String mPointerMode = "trackpad";
    private double mZoomScale = 1.0;
    private String mRemoteClipboard = "";
    private boolean mStickyCtrl = false;
    private boolean mStickyAlt = false;
    private boolean mStickyShift = false;
    private boolean mStickyMeta = false;
    private boolean mIsLandscape = false;
    private boolean mKeyboardVisible = false;
    private boolean mDockHidden = false;

    private String mVncPhase = "connecting";
    private String mStatusError = null;
    private int mRemoteWidth = 0;
    private int mRemoteHeight = 0;
    private boolean mSyncedOnConnect = false;

    private volatile String mVncOrigin = null;
    private final String mLoopbackSecret = generateLoopbackSecret();

    private TextView mTitleLabel;
    private TextView mStatusBadge;
    private TextView mZoomPill;
    private TextView mBootButton;
    private TextView mControlToggleButton;
    private TextView mWatchModePill;
    private TextView mRefreshButton;
    private TextView mHelpButton;
    private TextView mPointerModeBtn;
    private TextView mRecenterBtn;
    private TextView mZoomOutBtn;
    private TextView mZoomFitBtn;
    private TextView mZoomInBtn;
    private TextView mKeyboardDockBtn;
    private TextView mClipboardDockBtn;
    private TextView mScaleDockBtn;
    private TextView mOrientationDockBtn;
    private TextView mModCtrlBtn;
    private TextView mModAltBtn;
    private TextView mModShiftBtn;
    private TextView mModMetaBtn;
    private LinearLayout mTopBarContainer;
    private LinearLayout mBottomChromeContainer;
    private LinearLayout mDockContent;
    private TextView mDockShowPill;
    private LinearLayout mKeyboardBar;
    private EditText mTextInput;
    private WebView mWebView;

    private ServerSocket mProxySocket;
    private int mProxyPort = -1;
    private volatile boolean mProxyRunning = false;
    private volatile boolean mDestroyed = false;
    private int mStartPollCount = 0;
    private boolean mBootRequested = false;
    private boolean mAutoBootAttempted = false;
    private final Handler mMain = new Handler(Looper.getMainLooper());
    private final Runnable mPollRunnable = this::refreshStatus;
    private final Runnable mDockAutoHideRunnable = this::hideDockIfEligible;

    private static String generateLoopbackSecret() {
        byte[] bytes = new byte[24];
        new SecureRandom().nextBytes(bytes);
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        try {
            setTheme(dev.rokbot.app.R.style.Theme_RokBot_Dark);
            requestWindowFeature(Window.FEATURE_NO_TITLE);
        } catch (Throwable ignored) {}
        super.onCreate(savedInstanceState);

        mAgentId = getIntent().getStringExtra(EXTRA_AGENT_ID);
        mAgentName = getIntent().getStringExtra(EXTRA_AGENT_NAME);
        if (mAgentName == null || mAgentName.isEmpty()) {
            mAgentName = Localize.t(this, "Bot", "Bot");
        }
        mInteractive = getIntent().getBooleanExtra(EXTRA_INTERACTIVE, false);
        mIsLandscape = getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        mPointerMode = loadPointerModePref();

        buildUi();
        startLoopbackProxy();
        refreshStatus();
    }

    private String loadPointerModePref() {
        try {
            SharedPreferences sp = getSharedPreferences(PREFS_VNC, Context.MODE_PRIVATE);
            String saved = sp.getString(KEY_POINTER_MODE, "trackpad");
            return "direct".equals(saved) ? "direct" : "trackpad";
        } catch (Throwable ignored) {
            return "trackpad";
        }
    }

    private void savePointerModePref(String mode) {
        try {
            getSharedPreferences(PREFS_VNC, Context.MODE_PRIVATE)
                    .edit()
                    .putString(KEY_POINTER_MODE, mode)
                    .apply();
        } catch (Throwable ignored) {}
    }

    private void finishWithTransition() {
        finish();
        try {
            overridePendingTransition(android.R.anim.fade_in, android.R.anim.slide_out_right);
        } catch (Throwable ignored) {}
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (mKeyboardVisible) {
            toggleKeyboardBar();
            return;
        }
        finishWithTransition();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        mIsLandscape = newConfig.orientation == Configuration.ORIENTATION_LANDSCAPE;
        updateDockButtons();
        mMain.postDelayed(() -> {
            if (mDestroyed || mWebView == null) return;
            try {
                mWebView.evaluateJavascript("window.dispatchEvent(new Event('resize'));", null);
            } catch (Throwable ignored) {}
        }, 120L);
    }

    @Override
    protected void onDestroy() {
        mDestroyed = true;
        mMain.removeCallbacks(mPollRunnable);
        mMain.removeCallbacks(mDockAutoHideRunnable);
        stopLoopbackProxy();
        if (mWebView != null) {
            try {
                mWebView.removeJavascriptInterface("RokBotVncBridge");
                mWebView.destroy();
            } catch (Throwable ignored) {}
        }
        super.onDestroy();
    }

    private void buildUi() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(COLOR_BG_ROOT);

        // 1. Full-screen VNC WebView Stage (#0B1120)
        mWebView = new WebView(this);
        mWebView.setBackgroundColor(COLOR_BG_ROOT);
        WebSettings ws = mWebView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        // Disable WebView built-in zoom so vnc.ts focal pinch-zoom (1.0x-4.0x) & Trackpad gestures own touch
        ws.setSupportZoom(false);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setLoadWithOverviewMode(true);
        ws.setUseWideViewPort(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(mWebView, true);
        mWebView.addJavascriptInterface(new RokBotVncJsBridge(), "RokBotVncBridge");
        mWebView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                if (consoleMessage != null) {
                    String msg = consoleMessage.message();
                    if (msg != null && msg.contains("ResizeObserver loop")) {
                        return true;
                    }
                }
                return super.onConsoleMessage(consoleMessage);
            }

            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                if (result != null) result.confirm();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                if (result != null) result.cancel();
                return true;
            }

            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, JsPromptResult result) {
                if (result != null) result.cancel();
                return true;
            }
        });
        mWebView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (mDestroyed) return;
                mMain.postDelayed(() -> {
                    if (mDestroyed) return;
                    syncBridgeState();
                }, 250L);
            }

            @Override
            public void onReceivedError(WebView view, android.webkit.WebResourceRequest req, android.webkit.WebResourceError err) {
                if (req != null && req.isForMainFrame()) {
                    mMain.post(() -> {
                        if (mDestroyed) return;
                        mVncPhase = "error";
                        mStatusError = Localize.t(ComputerViewerActivity.this, "桌面加载失败: ", "Desktop load error: ") + err.getDescription();
                        updateStatusBadge();
                        Toast.makeText(ComputerViewerActivity.this, mStatusError, Toast.LENGTH_SHORT).show();
                    });
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, android.webkit.WebResourceRequest req, android.webkit.WebResourceResponse resp) {
                if (req != null && req.isForMainFrame()) {
                    mMain.post(() -> {
                        if (mDestroyed) return;
                        mVncPhase = "error";
                        mStatusError = Localize.t(ComputerViewerActivity.this, "桌面连接异常 HTTP ", "Desktop HTTP ") + resp.getStatusCode();
                        updateStatusBadge();
                        Toast.makeText(ComputerViewerActivity.this, mStatusError, Toast.LENGTH_SHORT).show();
                    });
                }
            }
        });
        mWebView.setContentDescription("computer_vnc_webview");
        root.addView(mWebView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // 2. Top Floating HUD Bar
        LinearLayout topWrap = new LinearLayout(this);
        topWrap.setOrientation(LinearLayout.VERTICAL);
        topWrap.setGravity(Gravity.CENTER_HORIZONTAL);

        mTopBarContainer = new LinearLayout(this);
        mTopBarContainer.setOrientation(LinearLayout.HORIZONTAL);
        mTopBarContainer.setGravity(Gravity.CENTER_VERTICAL);
        mTopBarContainer.setBackgroundColor(0xD90F172A);
        mTopBarContainer.setPadding(dp(10), dp(8), dp(10), dp(8));

        TextView backBtn = makeCircleGlyphButton("‹", "back_computer_button", v -> finishWithTransition());
        mTopBarContainer.addView(backBtn);

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams titleColLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        titleColLp.leftMargin = dp(10);
        titleColLp.rightMargin = dp(6);
        titleCol.setLayoutParams(titleColLp);

        mTitleLabel = new TextView(this);
        mTitleLabel.setText(Localize.t(this, mAgentName + " 的云电脑", mAgentName + "'s Cloud Computer"));
        mTitleLabel.setTextColor(COLOR_TEXT_PRIMARY);
        mTitleLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        mTitleLabel.setTypeface(Typeface.DEFAULT_BOLD);
        mTitleLabel.setSingleLine(true);
        mTitleLabel.setEllipsize(TextUtils.TruncateAt.END);
        titleCol.addView(mTitleLabel);

        mStatusBadge = new TextView(this);
        mStatusBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        mStatusBadge.setSingleLine(true);
        mStatusBadge.setEllipsize(TextUtils.TruncateAt.END);
        mStatusBadge.setPadding(0, dp(2), 0, 0);
        titleCol.addView(mStatusBadge);
        mTopBarContainer.addView(titleCol);

        mBootButton = makeActionPill(Localize.t(this, "启动", "Boot"), COLOR_ACCENT_BLUE, COLOR_ACCENT_BLUE, COLOR_TEXT_PRIMARY, v -> ensureDesktop());
        mBootButton.setVisibility(View.GONE);
        LinearLayout.LayoutParams bootLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bootLp.rightMargin = dp(6);
        mTopBarContainer.addView(mBootButton, bootLp);

        mZoomPill = makeActionPill("100%", COLOR_BG_SURFACE, COLOR_BORDER, COLOR_TEXT_PRIMARY, v -> resetRemoteZoom());
        mZoomPill.setContentDescription("zoom_reset_pill");
        LinearLayout.LayoutParams zoomPillLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        zoomPillLp.rightMargin = dp(6);
        mTopBarContainer.addView(mZoomPill, zoomPillLp);

        mHelpButton = makeCircleGlyphButton("?", "help_computer_button", v -> showUsingComputerHelpSheet());
        LinearLayout.LayoutParams helpLp = new LinearLayout.LayoutParams(dp(34), dp(34));
        helpLp.rightMargin = dp(6);
        mTopBarContainer.addView(mHelpButton, helpLp);

        mRefreshButton = makeCircleGlyphButton("↻", "refresh_computer_button", v -> refreshStatus());
        mTopBarContainer.addView(mRefreshButton);

        topWrap.addView(mTopBarContainer, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        topWrap.addView(makeHairline());

        // Slim top Watch-mode pill below top bar (never overlaps X11 bottom taskbar)
        mWatchModePill = new TextView(this);
        mWatchModePill.setText(Localize.t(this, "观看模式 · 点击「接管控制」以操作", "Watch mode · Tap Take Control to interact"));
        mWatchModePill.setTextColor(COLOR_TEXT_PRIMARY);
        mWatchModePill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        mWatchModePill.setTypeface(Typeface.DEFAULT_BOLD);
        mWatchModePill.setPadding(dp(12), dp(6), dp(12), dp(6));
        mWatchModePill.setBackground(roundRect(0xD90F172A, dp(18), COLOR_BORDER, Math.max(1, dp(1))));
        mWatchModePill.setSingleLine(true);
        mWatchModePill.setEllipsize(TextUtils.TruncateAt.END);
        mWatchModePill.setContentDescription("watch_mode_pill");
        mWatchModePill.setOnClickListener(v -> setInteractiveMode(true, false));
        LinearLayout.LayoutParams pillLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        pillLp.topMargin = dp(8);
        pillLp.leftMargin = dp(16);
        pillLp.rightMargin = dp(16);
        topWrap.addView(mWatchModePill, pillLp);

        FrameLayout.LayoutParams topWrapLp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        topWrapLp.gravity = Gravity.TOP;
        root.addView(topWrap, topWrapLp);

        // 3. Bottom Floating Auto-Hiding Workstation Dock + Keyboard Strip
        mBottomChromeContainer = new LinearLayout(this);
        mBottomChromeContainer.setOrientation(LinearLayout.VERTICAL);
        mBottomChromeContainer.setGravity(Gravity.CENTER_HORIZONTAL);

        mKeyboardBar = buildKeyboardBar();
        mKeyboardBar.setVisibility(View.GONE);
        mBottomChromeContainer.addView(mKeyboardBar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        mDockContent = buildBottomDock();
        mBottomChromeContainer.addView(mDockContent, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        FrameLayout.LayoutParams bottomLp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bottomLp.gravity = Gravity.BOTTOM;
        root.addView(mBottomChromeContainer, bottomLp);

        // Compact floating pill to restore auto-hidden dock
        mDockShowPill = makeActionPill(Localize.t(this, "⌃ 工具栏", "⌃ Controls"), 0xE60F172A, COLOR_BORDER, COLOR_TEXT_PRIMARY, v -> showDock(true));
        mDockShowPill.setContentDescription("show_dock_pill");
        mDockShowPill.setVisibility(View.GONE);
        FrameLayout.LayoutParams showPillLp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        showPillLp.gravity = Gravity.BOTTOM | Gravity.END;
        showPillLp.rightMargin = dp(14);
        showPillLp.bottomMargin = dp(14);
        root.addView(mDockShowPill, showPillLp);

        setContentView(root);
        applyDarkWorkstationInsets(root, topWrap, mBottomChromeContainer, mDockShowPill);
        updateControlChrome();
        updateDockButtons();
        updateStatusBadge();
        scheduleDockAutoHide();
    }

    private LinearLayout buildKeyboardBar() {
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.VERTICAL);
        bar.setBackgroundColor(0xF00F172A);
        bar.addView(makeHairline());

        LinearLayout inner = new LinearLayout(this);
        inner.setOrientation(LinearLayout.VERTICAL);
        inner.setPadding(dp(10), dp(8), dp(10), dp(8));

        // Row 1: Sticky modifiers + Arrow keys
        HorizontalScrollView modScroll = new HorizontalScrollView(this);
        modScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout modRow = new LinearLayout(this);
        modRow.setOrientation(LinearLayout.HORIZONTAL);
        modRow.setGravity(Gravity.CENTER_VERTICAL);

        mModCtrlBtn = makeQuickKeyChip("Ctrl", v -> toggleStickyModifier("ctrl"));
        mModAltBtn = makeQuickKeyChip("Alt", v -> toggleStickyModifier("alt"));
        mModShiftBtn = makeQuickKeyChip("Shift", v -> toggleStickyModifier("shift"));
        mModMetaBtn = makeQuickKeyChip("Win", v -> toggleStickyModifier("meta"));
        modRow.addView(mModCtrlBtn);
        modRow.addView(mModAltBtn);
        modRow.addView(mModShiftBtn);
        modRow.addView(mModMetaBtn);

        modRow.addView(makeQuickKeyChip("←", v -> sendKeyWithSticky("ArrowLeft", "ArrowLeft")));
        modRow.addView(makeQuickKeyChip("↑", v -> sendKeyWithSticky("ArrowUp", "ArrowUp")));
        modRow.addView(makeQuickKeyChip("↓", v -> sendKeyWithSticky("ArrowDown", "ArrowDown")));
        modRow.addView(makeQuickKeyChip("→", v -> sendKeyWithSticky("ArrowRight", "ArrowRight")));

        modScroll.addView(modRow);
        LinearLayout.LayoutParams modLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        modLp.bottomMargin = dp(6);
        inner.addView(modScroll, modLp);

        // Row 2: Special & shortcut keys
        HorizontalScrollView chipScroll = new HorizontalScrollView(this);
        chipScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout chipRow = new LinearLayout(this);
        chipRow.setOrientation(LinearLayout.HORIZONTAL);
        chipRow.setGravity(Gravity.CENTER_VERTICAL);

        chipRow.addView(makeQuickKeyChip("Esc", v -> sendKeyWithSticky("Escape", "Escape")));
        chipRow.addView(makeQuickKeyChip("Tab", v -> sendKeyWithSticky("Tab", "Tab")));
        chipRow.addView(makeQuickKeyChip("Enter", v -> sendKeyWithSticky("Enter", "Enter")));
        chipRow.addView(makeQuickKeyChip("⌫", v -> sendKeyWithSticky("Backspace", "Backspace")));
        chipRow.addView(makeQuickKeyChip("Ctrl+C", v -> { resetStickyModifiers(); sendRemoteKey("c", "KeyC", true, false, false, false); }));
        chipRow.addView(makeQuickKeyChip("Ctrl+V", v -> { resetStickyModifiers(); sendRemoteKey("v", "KeyV", true, false, false, false); }));
        chipRow.addView(makeQuickKeyChip("Ctrl+Alt+Del", v -> { resetStickyModifiers(); sendCtrlAltDel(); }));

        chipScroll.addView(chipRow);
        LinearLayout.LayoutParams chipLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        chipLp.bottomMargin = dp(8);
        inner.addView(chipScroll, chipLp);

        // Row 3: Native IME text entry
        LinearLayout inputRow = new LinearLayout(this);
        inputRow.setOrientation(LinearLayout.HORIZONTAL);
        inputRow.setGravity(Gravity.CENTER_VERTICAL);

        mTextInput = new EditText(this);
        mTextInput.setHint(Localize.t(this, "输入文本发送到云电脑…", "Type text to remote computer…"));
        mTextInput.setTextColor(COLOR_TEXT_PRIMARY);
        mTextInput.setHintTextColor(COLOR_TEXT_SECONDARY);
        mTextInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        mTextInput.setSingleLine(true);
        mTextInput.setImeOptions(EditorInfo.IME_ACTION_SEND);
        mTextInput.setPadding(dp(12), dp(9), dp(12), dp(9));
        mTextInput.setBackground(roundRect(COLOR_BG_SURFACE, dp(10), COLOR_BORDER, Math.max(1, dp(1))));
        mTextInput.setOnEditorActionListener((tv, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_SEND
                    || (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER && event.getAction() == KeyEvent.ACTION_DOWN)) {
                sendTypedInput();
                return true;
            }
            return false;
        });
        mTextInput.setOnKeyListener((v, keyCode, event) -> {
            if (event != null && event.getAction() == KeyEvent.ACTION_DOWN && keyCode == KeyEvent.KEYCODE_DEL) {
                if (mTextInput.getText() == null || mTextInput.getText().length() == 0) {
                    sendKeyWithSticky("Backspace", "Backspace");
                    return true;
                }
            }
            return false;
        });
        LinearLayout.LayoutParams inputLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        inputLp.rightMargin = dp(8);
        inputRow.addView(mTextInput, inputLp);

        TextView sendBtn = makeActionPill(Localize.t(this, "发送", "Send"), COLOR_ACCENT_BLUE, COLOR_ACCENT_BLUE, COLOR_TEXT_PRIMARY, v -> sendTypedInput());
        inputRow.addView(sendBtn);

        inner.addView(inputRow);
        bar.addView(inner);
        updateModifierChips();
        return bar;
    }

    private LinearLayout buildBottomDock() {
        LinearLayout dock = new LinearLayout(this);
        dock.setOrientation(LinearLayout.VERTICAL);
        dock.setBackground(roundRect(0xE80F172A, dp(18), COLOR_BORDER, Math.max(1, dp(1))));
        dock.setPadding(dp(10), dp(8), dp(10), dp(8));
        LinearLayout.LayoutParams dockOuterLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        dockOuterLp.leftMargin = dp(10);
        dockOuterLp.rightMargin = dp(10);
        dockOuterLp.bottomMargin = dp(10);
        dock.setLayoutParams(dockOuterLp);

        // Primary row: Take control / Watch Only + Trackpad/Direct + Recenter + Zoom -/Fit/+
        HorizontalScrollView row1Scroll = new HorizontalScrollView(this);
        row1Scroll.setHorizontalScrollBarEnabled(false);
        LinearLayout row1 = new LinearLayout(this);
        row1.setOrientation(LinearLayout.HORIZONTAL);
        row1.setGravity(Gravity.CENTER_VERTICAL);

        mControlToggleButton = makeActionPill("", COLOR_ACCENT_BLUE, COLOR_ACCENT_BLUE, COLOR_TEXT_PRIMARY, v -> {
            resetDockAutoHide();
            toggleControlMode();
        });
        mControlToggleButton.setContentDescription("toggle_control_button");
        LinearLayout.LayoutParams ctrlLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        ctrlLp.rightMargin = dp(6);
        row1.addView(mControlToggleButton, ctrlLp);

        mPointerModeBtn = makeQuickKeyChip("", v -> {
            resetDockAutoHide();
            togglePointerMode();
        });
        mPointerModeBtn.setContentDescription("pointer_mode_button");
        row1.addView(mPointerModeBtn);

        mRecenterBtn = makeQuickKeyChip(Localize.t(this, "回中", "Recenter"), v -> {
            resetDockAutoHide();
            recenterRemoteCursor();
        });
        mRecenterBtn.setContentDescription("recenter_pointer_button");
        row1.addView(mRecenterBtn);

        mZoomOutBtn = makeQuickKeyChip("−", v -> {
            resetDockAutoHide();
            adjustRemoteZoom(-0.25);
        });
        row1.addView(mZoomOutBtn);

        mZoomFitBtn = makeQuickKeyChip("Fit", v -> {
            resetDockAutoHide();
            resetRemoteZoom();
        });
        row1.addView(mZoomFitBtn);

        mZoomInBtn = makeQuickKeyChip("+", v -> {
            resetDockAutoHide();
            adjustRemoteZoom(0.25);
        });
        row1.addView(mZoomInBtn);

        TextView hideBtn = makeQuickKeyChip("⌄", v -> hideDock(true));
        hideBtn.setContentDescription("hide_dock_button");
        row1.addView(hideBtn);

        row1Scroll.addView(row1);
        LinearLayout.LayoutParams row1Lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        row1Lp.bottomMargin = dp(6);
        dock.addView(row1Scroll, row1Lp);

        // Secondary row: Keys, Clipboard, Fit/1:1, Orientation
        LinearLayout row2 = new LinearLayout(this);
        row2.setOrientation(LinearLayout.HORIZONTAL);
        row2.setGravity(Gravity.CENTER_VERTICAL);

        mKeyboardDockBtn = makeDockButton(Localize.t(this, "⌨ 键盘", "⌨ Keys"), v -> {
            resetDockAutoHide();
            toggleKeyboardBar();
        });
        mClipboardDockBtn = makeDockButton(Localize.t(this, "📋 剪贴板", "📋 Clipboard"), v -> {
            resetDockAutoHide();
            openClipboardPrompt();
        });
        mScaleDockBtn = makeDockButton("", v -> {
            resetDockAutoHide();
            toggleResizeMode();
        });
        mOrientationDockBtn = makeDockButton("", v -> {
            resetDockAutoHide();
            toggleOrientation();
        });

        row2.addView(mKeyboardDockBtn);
        row2.addView(mClipboardDockBtn);
        row2.addView(mScaleDockBtn);
        row2.addView(mOrientationDockBtn);
        dock.addView(row2, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return dock;
    }

    private TextView makeDockButton(String label, View.OnClickListener onClick) {
        TextView btn = new TextView(this);
        btn.setText(label);
        btn.setTextColor(COLOR_TEXT_PRIMARY);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        btn.setGravity(Gravity.CENTER);
        btn.setSingleLine(true);
        btn.setEllipsize(TextUtils.TruncateAt.END);
        btn.setPadding(dp(6), dp(9), dp(6), dp(9));
        btn.setBackground(roundRect(COLOR_BG_SURFACE, dp(10), COLOR_BORDER, Math.max(1, dp(1))));
        btn.setOnClickListener(onClick);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        lp.leftMargin = dp(3);
        lp.rightMargin = dp(3);
        btn.setLayoutParams(lp);
        return btn;
    }

    private TextView makeQuickKeyChip(String label, View.OnClickListener onClick) {
        TextView chip = new TextView(this);
        chip.setText(label);
        chip.setTextColor(COLOR_TEXT_PRIMARY);
        chip.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        chip.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        chip.setPadding(dp(11), dp(6), dp(11), dp(6));
        chip.setBackground(roundRect(COLOR_BG_SURFACE, dp(8), COLOR_BORDER, Math.max(1, dp(1))));
        chip.setOnClickListener(onClick);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.rightMargin = dp(6);
        chip.setLayoutParams(lp);
        return chip;
    }

    private TextView makeCircleGlyphButton(String glyph, String contentDesc, View.OnClickListener onClick) {
        TextView btn = new TextView(this);
        btn.setText(glyph);
        btn.setTextColor(COLOR_TEXT_PRIMARY);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        btn.setGravity(Gravity.CENTER);
        btn.setContentDescription(contentDesc);
        int size = dp(36);
        btn.setLayoutParams(new LinearLayout.LayoutParams(size, size));
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(COLOR_BG_SURFACE);
        bg.setStroke(Math.max(1, dp(1)), COLOR_BORDER);
        btn.setBackground(bg);
        btn.setOnClickListener(onClick);
        return btn;
    }

    private TextView makeActionPill(String label, int fillColor, int strokeColor, int textColor, View.OnClickListener onClick) {
        TextView pill = new TextView(this);
        pill.setText(label);
        pill.setTextColor(textColor);
        pill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        pill.setTypeface(Typeface.DEFAULT_BOLD);
        pill.setSingleLine(true);
        pill.setGravity(Gravity.CENTER);
        pill.setPadding(dp(12), dp(7), dp(12), dp(7));
        pill.setBackground(roundRect(fillColor, dp(18), strokeColor, Math.max(1, dp(1))));
        pill.setOnClickListener(onClick);
        return pill;
    }

    private View makeHairline() {
        View line = new View(this);
        line.setBackgroundColor(0xFF1E293B);
        line.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Math.max(1, dp(1))));
        return line;
    }

    private static GradientDrawable roundRect(int fill, float radiusPx, int stroke, int strokePx) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setCornerRadius(radiusPx);
        if (strokePx > 0) {
            d.setStroke(strokePx, stroke);
        }
        return d;
    }

    private int dp(float val) {
        return UiChrome.dp(this, val);
    }

    @SuppressWarnings("deprecation")
    private void applyDarkWorkstationInsets(View root, View topWrap, View bottomWrap, View showPill) {
        try {
            if (getActionBar() != null) {
                getActionBar().hide();
            }
            Window window = getWindow();
            if (window != null) {
                View decor = window.getDecorView();
                decor.setBackgroundColor(COLOR_BG_ROOT);
                window.setBackgroundDrawable(new ColorDrawable(COLOR_BG_ROOT));
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    window.setStatusBarColor(COLOR_BG_BAR);
                    window.setNavigationBarColor(COLOR_BG_BAR);
                }
                if (Build.VERSION.SDK_INT >= 30) {
                    WindowInsetsController controller = window.getInsetsController();
                    if (controller != null) {
                        int lightFlags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                                | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                        controller.setSystemBarsAppearance(0, lightFlags);
                    }
                } else if (Build.VERSION.SDK_INT >= 23) {
                    int flags = decor.getSystemUiVisibility();
                    flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    if (Build.VERSION.SDK_INT >= 26) {
                        flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    }
                    decor.setSystemUiVisibility(flags);
                }
            }

            if (Build.VERSION.SDK_INT >= 30) {
                root.setOnApplyWindowInsetsListener((v, insets) -> {
                    Insets bars = insets.getInsets(
                            WindowInsets.Type.systemBars()
                                    | WindowInsets.Type.displayCutout()
                                    | WindowInsets.Type.ime()
                    );
                    if (topWrap != null) {
                        topWrap.setPadding(bars.left, bars.top, bars.right, 0);
                    }
                    if (bottomWrap != null) {
                        bottomWrap.setPadding(bars.left, 0, bars.right, bars.bottom);
                    }
                    if (showPill != null) {
                        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) showPill.getLayoutParams();
                        lp.bottomMargin = bars.bottom + dp(14);
                        lp.rightMargin = bars.right + dp(14);
                        showPill.setLayoutParams(lp);
                    }
                    return WindowInsets.CONSUMED;
                });
                root.requestApplyInsets();
            } else {
                int resId = getResources().getIdentifier("status_bar_height", "dimen", "android");
                int topFallback = resId > 0 ? getResources().getDimensionPixelSize(resId) : dp(28);
                if (topWrap != null) {
                    topWrap.setPadding(0, topFallback, 0, 0);
                }
            }
        } catch (Throwable ignored) {}
    }

    private void scheduleDockAutoHide() {
        mMain.removeCallbacks(mDockAutoHideRunnable);
        if (mInteractive && !mKeyboardVisible && !mDockHidden) {
            mMain.postDelayed(mDockAutoHideRunnable, DOCK_AUTO_HIDE_MS);
        }
    }

    private void resetDockAutoHide() {
        if (mDockHidden) {
            showDock(false);
        }
        scheduleDockAutoHide();
    }

    private void hideDockIfEligible() {
        if (mDestroyed || !mInteractive || mKeyboardVisible) return;
        hideDock(false);
    }

    private void hideDock(boolean userInitiated) {
        mMain.removeCallbacks(mDockAutoHideRunnable);
        mDockHidden = true;
        if (mBottomChromeContainer != null) {
            mBottomChromeContainer.animate()
                    .alpha(0f)
                    .translationY(dp(24))
                    .setDuration(180L)
                    .withEndAction(() -> {
                        if (mDockHidden && mBottomChromeContainer != null) {
                            mBottomChromeContainer.setVisibility(View.GONE);
                        }
                    })
                    .start();
        }
        if (mDockShowPill != null) {
            mDockShowPill.setVisibility(View.VISIBLE);
            mDockShowPill.setAlpha(0f);
            mDockShowPill.animate().alpha(1f).setDuration(180L).start();
        }
    }

    private void showDock(boolean resetTimer) {
        mDockHidden = false;
        if (mBottomChromeContainer != null) {
            mBottomChromeContainer.setVisibility(View.VISIBLE);
            mBottomChromeContainer.animate()
                    .alpha(1f)
                    .translationY(0f)
                    .setDuration(180L)
                    .start();
        }
        if (mDockShowPill != null) {
            mDockShowPill.setVisibility(View.GONE);
        }
        if (resetTimer) {
            scheduleDockAutoHide();
        }
    }

    private void updateControlChrome() {
        if (mControlToggleButton != null) {
            if (mInteractive) {
                mControlToggleButton.setText(Localize.t(this, "仅观看", "Watch Only"));
                mControlToggleButton.setTextColor(0xFFFBBF24);
                mControlToggleButton.setBackground(roundRect(COLOR_BG_SURFACE, dp(18), COLOR_ACCENT_AMBER, Math.max(1, dp(1))));
            } else {
                mControlToggleButton.setText(Localize.t(this, "接管控制", "Take Control"));
                mControlToggleButton.setTextColor(COLOR_TEXT_PRIMARY);
                mControlToggleButton.setBackground(roundRect(COLOR_ACCENT_BLUE, dp(18), COLOR_ACCENT_BLUE, Math.max(1, dp(1))));
            }
        }
        if (mWatchModePill != null) {
            mWatchModePill.setVisibility(mInteractive ? View.GONE : View.VISIBLE);
        }
        if (!mInteractive && mDockHidden) {
            showDock(false);
        } else {
            scheduleDockAutoHide();
        }
        updateStatusBadge();
    }

    private void updateDockButtons() {
        boolean isTrackpad = "trackpad".equals(mPointerMode);
        if (mPointerModeBtn != null) {
            mPointerModeBtn.setText(isTrackpad
                    ? Localize.t(this, "触控板", "Trackpad")
                    : Localize.t(this, "直触", "Direct"));
            int bg = isTrackpad ? 0xFF1D4ED8 : COLOR_BG_SURFACE;
            int stroke = isTrackpad ? COLOR_ACCENT_BLUE_LIGHT : COLOR_BORDER;
            mPointerModeBtn.setBackground(roundRect(bg, dp(8), stroke, Math.max(1, dp(1))));
        }
        if (mRecenterBtn != null) {
            mRecenterBtn.setVisibility(isTrackpad ? View.VISIBLE : View.GONE);
        }
        if (mZoomPill != null) {
            int pct = (int) Math.round(mZoomScale * 100.0);
            mZoomPill.setText(pct + "%");
            boolean zoomed = pct > 101;
            mZoomPill.setBackground(roundRect(
                    zoomed ? 0xFF1E3A8A : COLOR_BG_SURFACE,
                    dp(16),
                    zoomed ? COLOR_ACCENT_BLUE_LIGHT : COLOR_BORDER,
                    Math.max(1, dp(1))
            ));
        }
        if (mKeyboardDockBtn != null) {
            int bg = mKeyboardVisible ? COLOR_ACCENT_BLUE : COLOR_BG_SURFACE;
            int stroke = mKeyboardVisible ? COLOR_ACCENT_BLUE : COLOR_BORDER;
            mKeyboardDockBtn.setBackground(roundRect(bg, dp(10), stroke, Math.max(1, dp(1))));
        }
        if (mScaleDockBtn != null) {
            boolean isFit = !"off".equals(mResizeMode);
            mScaleDockBtn.setText(isFit
                    ? Localize.t(this, "⊞ 自适应", "⊞ Fit")
                    : "⊞ 1:1");
            int bg = isFit ? COLOR_BG_SURFACE : 0xFF1D4ED8;
            int stroke = isFit ? COLOR_BORDER : COLOR_ACCENT_BLUE_LIGHT;
            mScaleDockBtn.setBackground(roundRect(bg, dp(10), stroke, Math.max(1, dp(1))));
        }
        if (mOrientationDockBtn != null) {
            mOrientationDockBtn.setText(mIsLandscape
                    ? Localize.t(this, "⟳ 竖屏", "⟳ Portrait")
                    : Localize.t(this, "⟳ 横屏", "⟳ Landscape"));
        }
    }

    private void updateModifierChips() {
        applyModifierChipStyle(mModCtrlBtn, mStickyCtrl);
        applyModifierChipStyle(mModAltBtn, mStickyAlt);
        applyModifierChipStyle(mModShiftBtn, mStickyShift);
        applyModifierChipStyle(mModMetaBtn, mStickyMeta);
    }

    private void applyModifierChipStyle(TextView chip, boolean active) {
        if (chip == null) return;
        chip.setBackground(roundRect(
                active ? COLOR_ACCENT_BLUE : COLOR_BG_SURFACE,
                dp(8),
                active ? COLOR_ACCENT_BLUE_LIGHT : COLOR_BORDER,
                Math.max(1, dp(1))
        ));
        chip.setTextColor(active ? 0xFFFFFFFF : COLOR_TEXT_PRIMARY);
    }

    private void toggleStickyModifier(String mod) {
        if ("ctrl".equals(mod)) mStickyCtrl = !mStickyCtrl;
        else if ("alt".equals(mod)) mStickyAlt = !mStickyAlt;
        else if ("shift".equals(mod)) mStickyShift = !mStickyShift;
        else if ("meta".equals(mod)) mStickyMeta = !mStickyMeta;
        updateModifierChips();
    }

    private void resetStickyModifiers() {
        if (!mStickyCtrl && !mStickyAlt && !mStickyShift && !mStickyMeta) return;
        mStickyCtrl = false;
        mStickyAlt = false;
        mStickyShift = false;
        mStickyMeta = false;
        updateModifierChips();
    }

    private void sendKeyWithSticky(String key, String code) {
        sendRemoteKey(key, code, mStickyCtrl, mStickyAlt, mStickyShift, mStickyMeta);
        resetStickyModifiers();
    }

    private void updateStatusBadge() {
        if (mStatusBadge == null) return;
        int dotColor;
        String text;
        if (mStatusError != null && !mStatusError.isEmpty()) {
            dotColor = COLOR_ACCENT_RED;
            text = "● " + mStatusError;
        } else if ("connected".equals(mVncPhase) || "reconnected".equals(mVncPhase)) {
            dotColor = mInteractive ? COLOR_ACCENT_BLUE_LIGHT : COLOR_ACCENT_GREEN;
            String stateText = mInteractive
                    ? Localize.t(this, "操作中", "Controlling")
                    : Localize.t(this, "观看中", "Watching");
            String resSuffix = (mRemoteWidth > 0 && mRemoteHeight > 0)
                    ? (" · " + mRemoteWidth + "×" + mRemoteHeight)
                    : "";
            text = "● " + stateText + resSuffix;
        } else if ("disconnected".equals(mVncPhase)) {
            dotColor = COLOR_ACCENT_RED;
            text = "● " + Localize.t(this, "已断开", "Disconnected");
        } else {
            dotColor = COLOR_ACCENT_AMBER;
            text = "● " + Localize.t(this, "连接中…", "Connecting…");
        }

        SpannableStringBuilder ssb = new SpannableStringBuilder(text);
        ssb.setSpan(new ForegroundColorSpan(dotColor), 0, 1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        ssb.setSpan(new ForegroundColorSpan(COLOR_TEXT_SECONDARY), 1, text.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        mStatusBadge.setText(ssb);
    }

    private void toggleControlMode() {
        setInteractiveMode(!mInteractive, mInteractive);
    }

    private void setInteractiveMode(boolean interactive, boolean callHandBackRpc) {
        mInteractive = interactive;
        updateControlChrome();
        try {
            JSONObject cmd = new JSONObject()
                    .put("rokbotVncCmd", "setViewOnly")
                    .put("value", !interactive);
            execVncCommand(cmd);
            if (interactive) {
                execVncCommand(new JSONObject().put("rokbotVncCmd", "focus"));
            }
        } catch (Throwable ignored) {}

        if (callHandBackRpc && !interactive && mAgentId != null && !mAgentId.isEmpty()) {
            callHandBackForeverBox();
        }
    }

    private void togglePointerMode() {
        mPointerMode = "trackpad".equals(mPointerMode) ? "direct" : "trackpad";
        savePointerModePref(mPointerMode);
        updateDockButtons();
        try {
            execVncCommand(new JSONObject()
                    .put("rokbotVncCmd", "setPointerMode")
                    .put("mode", mPointerMode));
        } catch (Throwable ignored) {}
    }

    private void recenterRemoteCursor() {
        try {
            execVncCommand(new JSONObject().put("rokbotVncCmd", "recenter"));
            Toast.makeText(this, Localize.t(this, "指针已回中", "Pointer recentered"), Toast.LENGTH_SHORT).show();
        } catch (Throwable ignored) {}
    }

    private void adjustRemoteZoom(double delta) {
        double target = Math.max(1.0, Math.min(4.0, Math.round((mZoomScale + delta) * 100.0) / 100.0));
        mZoomScale = target;
        updateDockButtons();
        try {
            if (target <= 1.0) {
                execVncCommand(new JSONObject().put("rokbotVncCmd", "resetZoom"));
            } else {
                execVncCommand(new JSONObject()
                        .put("rokbotVncCmd", "setZoom")
                        .put("scale", target));
            }
        } catch (Throwable ignored) {}
    }

    private void resetRemoteZoom() {
        mZoomScale = 1.0;
        updateDockButtons();
        try {
            execVncCommand(new JSONObject().put("rokbotVncCmd", "resetZoom"));
        } catch (Throwable ignored) {}
    }

    private void syncBridgeState() {
        try {
            execVncCommand(new JSONObject()
                    .put("rokbotVncCmd", "setViewOnly")
                    .put("value", !mInteractive));
            execVncCommand(new JSONObject()
                    .put("rokbotVncCmd", "setResizeMode")
                    .put("mode", mResizeMode));
            execVncCommand(new JSONObject()
                    .put("rokbotVncCmd", "setPointerMode")
                    .put("mode", mPointerMode));
            if (mInteractive) {
                execVncCommand(new JSONObject().put("rokbotVncCmd", "focus"));
            }
        } catch (Throwable ignored) {}
    }

    private void showUsingComputerHelpSheet() {
        final Dialog sheet = new Dialog(this, android.R.style.Theme_Translucent_NoTitleBar);
        Window win = sheet.getWindow();
        if (win != null) {
            win.setBackgroundDrawable(new ColorDrawable(0x99000000));
            win.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
            win.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
            win.setDimAmount(0.55f);
        }

        FrameLayout overlay = new FrameLayout(this);
        overlay.setOnClickListener(v -> sheet.dismiss());

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(0xFFF8FAFC);
        float r = dp(24);
        cardBg.setCornerRadii(new float[]{r, r, r, r, 0, 0, 0, 0});
        card.setBackground(cardBg);
        card.setPadding(dp(20), dp(18), dp(20), dp(24));
        card.setOnClickListener(v -> {}); // consume taps inside sheet

        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        TextView closeBtn = new TextView(this);
        closeBtn.setText("✕");
        closeBtn.setTextColor(0xFF0F172A);
        closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f);
        closeBtn.setTypeface(Typeface.DEFAULT_BOLD);
        closeBtn.setGravity(Gravity.CENTER);
        GradientDrawable closeBg = new GradientDrawable();
        closeBg.setShape(GradientDrawable.OVAL);
        closeBg.setColor(0xFFFFFFFF);
        closeBg.setStroke(Math.max(1, dp(1)), 0xFFE2E8F0);
        closeBtn.setBackground(closeBg);
        closeBtn.setOnClickListener(v -> sheet.dismiss());
        header.addView(closeBtn, new LinearLayout.LayoutParams(dp(40), dp(40)));

        TextView sheetTitle = new TextView(this);
        sheetTitle.setText(Localize.t(this, "使用说明", "Using the computer"));
        sheetTitle.setTextColor(0xFF0F172A);
        sheetTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f);
        sheetTitle.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        titleLp.leftMargin = dp(14);
        header.addView(sheetTitle, titleLp);
        card.addView(header);

        ScrollView scroll = new ScrollView(this);
        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(0, dp(14), 0, dp(8));

        body.addView(makeHelpSectionHeader(Localize.t(this, "操作方式", "Moving around")));
        LinearLayout movingGroup = makeHelpGroupCard();
        movingGroup.addView(makeHelpRow("◉",
                Localize.t(this, "接管控制", "Take control"),
                Localize.t(this, "默认处于观看模式，点击底部「接管控制」即可点击与输入；Bot 请求协助时将自动进入控制模式。",
                        "You start out watching. Tap Take control in the bottom bar to click and type. When the Bot asks for help, you start in control.")));
        movingGroup.addView(makeHelpDivider());
        movingGroup.addView(makeHelpRow("⇅",
                Localize.t(this, "双指滚动", "Scroll"),
                Localize.t(this, "100% 缩放下，双指上下/左右滑动可滚动远程窗口内容。",
                        "Drag with two fingers.")));
        movingGroup.addView(makeHelpDivider());
        movingGroup.addView(makeHelpRow("◹",
                Localize.t(this, "点击与拖拽", "Click and drag"),
                Localize.t(this, "直触模式下轻点即点击、单指拖拽即框选；触控板模式下可移动虚拟指针，双击并按住即可拖拽。",
                        "Tap to click where you tapped. One finger drags.")));
        movingGroup.addView(makeHelpDivider());
        movingGroup.addView(makeHelpRow("☰",
                Localize.t(this, "右键菜单", "Right-click"),
                Localize.t(this, "双指轻点（触控板与直触通用）或直触模式下长按即可触发右键。",
                        "Tap with two fingers, or press and hold.")));
        movingGroup.addView(makeHelpDivider());
        movingGroup.addView(makeHelpRow("⊕",
                Localize.t(this, "双指缩放 (1.0x–4.0x)", "Zoom in"),
                Localize.t(this, "双指捏合围绕中心放大至 400%；放大后双指拖拽可平移画布，点击顶部百分比可重置。",
                        "Pinch to zoom. Zoomed in, two fingers pan instead of scrolling.")));
        body.addView(movingGroup);

        body.addView(makeHelpSectionHeader(Localize.t(this, "指针、键盘与剪贴板", "Trackpad, keyboard & clipboard")));
        LinearLayout extraGroup = makeHelpGroupCard();
        extraGroup.addView(makeHelpRow("🖱",
                Localize.t(this, "触控板模式", "Trackpad mode"),
                Localize.t(this, "底部栏可随时切换「触控板 / 直触」，并使用「回中」将虚拟光标快速移回屏幕中央。",
                        "Switch Trackpad vs Direct Touch in the bottom dock, and tap Recenter to snap the virtual cursor back to center.")));
        extraGroup.addView(makeHelpDivider());
        extraGroup.addView(makeHelpRow("⌨",
                Localize.t(this, "键盘与修饰键", "Keyboard & shortcuts"),
                Localize.t(this, "展开键盘条可使用 Ctrl / Alt / Shift / Win 粘滞修饰键、方向键、常用组合键及系统输入法。",
                        "Open Keys for sticky modifiers (Ctrl/Alt/Shift/Win), arrow keys, shortcuts, and native text input.")));
        extraGroup.addView(makeHelpDivider());
        extraGroup.addView(makeHelpRow("📋",
                Localize.t(this, "双向剪贴板", "Clipboard sync"),
                Localize.t(this, "支持从本机粘贴发送到云电脑，也可一键将远程剪贴板内容复制回手机。",
                        "Send local text to the remote clipboard or copy remote clipboard text back to your phone.")));
        body.addView(extraGroup);

        scroll.addView(body);
        card.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        FrameLayout.LayoutParams cardLp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cardLp.gravity = Gravity.BOTTOM;
        overlay.addView(card, cardLp);
        sheet.setContentView(overlay);
        sheet.show();
    }

    private TextView makeHelpSectionHeader(String title) {
        TextView tv = new TextView(this);
        tv.setText(title);
        tv.setTextColor(0xFF94A3B8);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(10);
        lp.bottomMargin = dp(8);
        lp.leftMargin = dp(4);
        tv.setLayoutParams(lp);
        return tv;
    }

    private LinearLayout makeHelpGroupCard() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(roundRect(0xFFFFFFFF, dp(16), 0xFFE2E8F0, Math.max(1, dp(1))));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(10);
        card.setLayoutParams(lp);
        return card;
    }

    private LinearLayout makeHelpRow(String glyph, String title, String desc) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.TOP);
        row.setPadding(dp(14), dp(13), dp(14), dp(13));

        TextView icon = new TextView(this);
        icon.setText(glyph);
        icon.setTextColor(0xFF64748B);
        icon.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f);
        icon.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams iconLp = new LinearLayout.LayoutParams(dp(28), dp(24));
        iconLp.rightMargin = dp(12);
        row.addView(icon, iconLp);

        LinearLayout textCol = new LinearLayout(this);
        textCol.setOrientation(LinearLayout.VERTICAL);
        TextView titleTv = new TextView(this);
        titleTv.setText(title);
        titleTv.setTextColor(0xFF0F172A);
        titleTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
        titleTv.setTypeface(Typeface.DEFAULT_BOLD);
        textCol.addView(titleTv);

        TextView descTv = new TextView(this);
        descTv.setText(desc);
        descTv.setTextColor(0xFF64748B);
        descTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        LinearLayout.LayoutParams descLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        descLp.topMargin = dp(3);
        textCol.addView(descTv, descLp);

        row.addView(textCol, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        return row;
    }

    private View makeHelpDivider() {
        View v = new View(this);
        v.setBackgroundColor(0xFFF1F5F9);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Math.max(1, dp(1)));
        lp.leftMargin = dp(54);
        v.setLayoutParams(lp);
        return v;
    }

    private void callHandBackForeverBox() {
        final String agentId = mAgentId;
        new Thread(() -> {
            try {
                String server = HostApiClient.resolveServer(this);
                String token = Storage.getToken(this);
                if (server == null || server.isEmpty() || token == null || token.isEmpty()) return;
                byte[] payload = new JSONObject().put("id", agentId).toString().getBytes(StandardCharsets.UTF_8);
                HostApiClient.rawRequest(
                        server + "/api/handBackForeverBox",
                        "POST",
                        token,
                        payload,
                        "application/json",
                        15000,
                        20000,
                        true
                );
                mMain.post(() -> {
                    if (mDestroyed) return;
                    Toast.makeText(this, Localize.t(this, "已交还控制权给 Bot", "Handed control back to Bot"), Toast.LENGTH_SHORT).show();
                });
            } catch (Throwable ignored) {}
        }, "RokBotHandBack").start();
    }

    private void toggleKeyboardBar() {
        mKeyboardVisible = !mKeyboardVisible;
        mKeyboardBar.setVisibility(mKeyboardVisible ? View.VISIBLE : View.GONE);
        updateDockButtons();
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        if (mKeyboardVisible) {
            mMain.removeCallbacks(mDockAutoHideRunnable);
            mTextInput.requestFocus();
            if (imm != null) {
                imm.showSoftInput(mTextInput, InputMethodManager.SHOW_IMPLICIT);
            }
        } else {
            if (imm != null) {
                imm.hideSoftInputFromWindow(mTextInput.getWindowToken(), 0);
            }
            scheduleDockAutoHide();
        }
    }

    private void sendTypedInput() {
        if (mTextInput == null) return;
        String text = mTextInput.getText() != null ? mTextInput.getText().toString() : "";
        if (text.isEmpty()) return;
        try {
            execVncCommand(new JSONObject()
                    .put("rokbotVncCmd", "typeText")
                    .put("text", text));
            mTextInput.setText("");
        } catch (Throwable ignored) {}
    }

    private void sendRemoteKey(String key, String code, boolean ctrl, boolean alt, boolean shift, boolean meta) {
        try {
            JSONObject cmd = new JSONObject()
                    .put("rokbotVncCmd", "sendKey")
                    .put("key", key)
                    .put("code", code)
                    .put("ctrl", ctrl)
                    .put("alt", alt)
                    .put("shift", shift)
                    .put("meta", meta);
            execVncCommand(cmd);
        } catch (Throwable ignored) {}
    }

    private void sendCtrlAltDel() {
        try {
            execVncCommand(new JSONObject().put("rokbotVncCmd", "sendCtrlAltDel"));
        } catch (Throwable ignored) {}
    }

    private void openClipboardPrompt() {
        String clipInitial = "";
        try {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null && cm.hasPrimaryClip()) {
                ClipData clip = cm.getPrimaryClip();
                if (clip != null && clip.getItemCount() > 0) {
                    CharSequence seq = clip.getItemAt(0).coerceToText(this);
                    if (seq != null) clipInitial = seq.toString();
                }
            }
        } catch (Throwable ignored) {}

        LinearLayout wrap = new LinearLayout(this);
        wrap.setOrientation(LinearLayout.VERTICAL);
        wrap.setPadding(dp(18), dp(12), dp(18), dp(8));

        // 1. Remote -> Local copy section
        TextView remoteLabel = new TextView(this);
        remoteLabel.setText(Localize.t(this, "来自云电脑的剪贴板", "From Remote Computer"));
        remoteLabel.setTextColor(COLOR_TEXT_SECONDARY);
        remoteLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        remoteLabel.setTypeface(Typeface.DEFAULT_BOLD);
        wrap.addView(remoteLabel);

        LinearLayout remoteRow = new LinearLayout(this);
        remoteRow.setOrientation(LinearLayout.HORIZONTAL);
        remoteRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams remoteRowLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        remoteRowLp.topMargin = dp(6);
        remoteRowLp.bottomMargin = dp(14);

        TextView remotePreview = new TextView(this);
        remotePreview.setText(mRemoteClipboard.isEmpty()
                ? Localize.t(this, "（暂无远程剪贴板内容）", "(Empty)")
                : mRemoteClipboard);
        remotePreview.setTextColor(mRemoteClipboard.isEmpty() ? COLOR_TEXT_SECONDARY : COLOR_TEXT_PRIMARY);
        remotePreview.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        remotePreview.setMaxLines(3);
        remotePreview.setEllipsize(TextUtils.TruncateAt.END);
        remotePreview.setPadding(dp(10), dp(8), dp(10), dp(8));
        remotePreview.setBackground(roundRect(COLOR_BG_SURFACE, dp(10), COLOR_BORDER, Math.max(1, dp(1))));
        LinearLayout.LayoutParams prevLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        prevLp.rightMargin = dp(8);
        remoteRow.addView(remotePreview, prevLp);

        TextView copyLocalBtn = makeActionPill(
                Localize.t(this, "复制到本机", "Copy"),
                mRemoteClipboard.isEmpty() ? COLOR_BG_SURFACE : COLOR_ACCENT_GREEN,
                mRemoteClipboard.isEmpty() ? COLOR_BORDER : COLOR_ACCENT_GREEN,
                mRemoteClipboard.isEmpty() ? COLOR_TEXT_SECONDARY : 0xFF052E16,
                v -> {
                    if (mRemoteClipboard.isEmpty()) return;
                    try {
                        ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                        if (cm != null) {
                            cm.setPrimaryClip(ClipData.newPlainText("RokBot Remote", mRemoteClipboard));
                            Toast.makeText(this, Localize.t(this, "已复制到本机剪贴板", "Copied to phone clipboard"), Toast.LENGTH_SHORT).show();
                        }
                    } catch (Throwable ignored) {}
                }
        );
        remoteRow.addView(copyLocalBtn);
        wrap.addView(remoteRow, remoteRowLp);

        // 2. Local -> Remote paste section
        TextView sendLabel = new TextView(this);
        sendLabel.setText(Localize.t(this, "发送到云电脑剪贴板", "Paste to Remote Computer"));
        sendLabel.setTextColor(COLOR_TEXT_SECONDARY);
        sendLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        sendLabel.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams sendLabelLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        sendLabelLp.bottomMargin = dp(6);
        wrap.addView(sendLabel, sendLabelLp);

        final EditText edit = new EditText(this);
        edit.setText(clipInitial);
        edit.setHint(Localize.t(this, "粘贴或输入要发送到 Linux 剪贴板的文本", "Paste or enter text for remote X11 clipboard"));
        edit.setTextColor(COLOR_TEXT_PRIMARY);
        edit.setHintTextColor(COLOR_TEXT_SECONDARY);
        edit.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        edit.setMinLines(2);
        edit.setMaxLines(5);
        edit.setPadding(dp(12), dp(10), dp(12), dp(10));
        edit.setBackground(roundRect(COLOR_BG_SURFACE, dp(10), COLOR_BORDER, Math.max(1, dp(1))));
        wrap.addView(edit);

        AlertDialog dialog = new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle(Localize.t(this, "双向剪贴板", "Clipboard Sync"))
                .setView(wrap)
                .setPositiveButton(Localize.t(this, "发送到云电脑", "Paste to Remote"), (d, which) -> {
                    String txt = edit.getText() != null ? edit.getText().toString() : "";
                    try {
                        execVncCommand(new JSONObject()
                                .put("rokbotVncCmd", "sendClipboard")
                                .put("text", txt));
                        Toast.makeText(this, Localize.t(this, "已推送到远程剪贴板", "Sent to remote clipboard"), Toast.LENGTH_SHORT).show();
                    } catch (Throwable ignored) {}
                })
                .setNegativeButton(Localize.t(this, "关闭", "Close"), null)
                .create();
        dialog.show();
        try {
            if (dialog.getWindow() != null) {
                dialog.getWindow().setBackgroundDrawable(roundRect(COLOR_BG_BAR, dp(18), COLOR_BORDER, Math.max(1, dp(1))));
            }
            if (dialog.getButton(AlertDialog.BUTTON_POSITIVE) != null) {
                dialog.getButton(AlertDialog.BUTTON_POSITIVE).setTextColor(COLOR_ACCENT_BLUE_LIGHT);
            }
            if (dialog.getButton(AlertDialog.BUTTON_NEGATIVE) != null) {
                dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setTextColor(COLOR_TEXT_SECONDARY);
            }
        } catch (Throwable ignored) {}
    }

    private void toggleResizeMode() {
        mResizeMode = "off".equals(mResizeMode) ? "scale" : "off";
        updateDockButtons();
        try {
            execVncCommand(new JSONObject()
                    .put("rokbotVncCmd", "setResizeMode")
                    .put("mode", mResizeMode));
        } catch (Throwable ignored) {}
        resetRemoteZoom();
    }

    private void toggleOrientation() {
        mIsLandscape = !mIsLandscape;
        setRequestedOrientation(mIsLandscape
                ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        updateDockButtons();
    }

    private void execVncCommand(JSONObject cmd) {
        if (mDestroyed || mWebView == null || cmd == null) return;
        String payload = cmd.toString()
                .replace("\u2028", "\\u2028")
                .replace("\u2029", "\\u2029");
        String js = "window.__rokbotVncExec && window.__rokbotVncExec(" + payload + ");";
        mWebView.evaluateJavascript(js, null);
    }

    private final class RokBotVncJsBridge {
        @JavascriptInterface
        public void onState(String rawJson) {
            if (rawJson == null || rawJson.isEmpty() || mDestroyed) return;
            try {
                JSONObject obj = new JSONObject(rawJson);
                if (obj.optInt("rokbotVnc", 0) != 1) return;
                String phase = obj.optString("phase", "");
                int width = obj.optInt("width", 0);
                int height = obj.optInt("height", 0);
                boolean hasViewOnly = obj.has("viewOnly");
                boolean bridgeViewOnly = obj.optBoolean("viewOnly", !mInteractive);
                double bridgeZoom = obj.has("zoom") ? obj.optDouble("zoom", mZoomScale) : mZoomScale;
                String bridgePointerMode = obj.optString("pointerMode", "");
                boolean hasRemoteClip = obj.has("remoteClipboard");
                String bridgeRemoteClip = obj.optString("remoteClipboard", "");
                mMain.post(() -> {
                    if (mDestroyed) return;
                    if (!phase.isEmpty()) {
                        mVncPhase = phase;
                        if ("connected".equals(phase) || "reconnected".equals(phase)) {
                            mStatusError = null;
                        }
                    }
                    if (width > 0 && height > 0) {
                        mRemoteWidth = width;
                        mRemoteHeight = height;
                    }
                    if (Double.isFinite(bridgeZoom) && bridgeZoom >= 1.0 && bridgeZoom <= 4.0) {
                        mZoomScale = bridgeZoom;
                    }
                    if ("trackpad".equals(bridgePointerMode) || "direct".equals(bridgePointerMode)) {
                        if (!bridgePointerMode.equals(mPointerMode)) {
                            mPointerMode = bridgePointerMode;
                            savePointerModePref(mPointerMode);
                        }
                    }
                    if (hasRemoteClip) {
                        mRemoteClipboard = bridgeRemoteClip;
                    }
                    if (("connected".equals(phase) || "reconnected".equals(phase)) && !mSyncedOnConnect) {
                        mSyncedOnConnect = true;
                        if (hasViewOnly && bridgeViewOnly != !mInteractive) {
                            syncBridgeState();
                        }
                    }
                    updateDockButtons();
                    updateStatusBadge();
                });
            } catch (Throwable ignored) {}
        }
    }

    static String enforceVncQueryParams(String pathAndQuery, boolean interactive, String resizeMode) {
        if (pathAndQuery == null || pathAndQuery.isEmpty()) return "/";
        int qIdx = pathAndQuery.indexOf('?');
        String basePath = qIdx >= 0 ? pathAndQuery.substring(0, qIdx) : pathAndQuery;
        String rawQuery = qIdx >= 0 ? pathAndQuery.substring(qIdx + 1) : "";

        List<String> kept = new ArrayList<>();
        if (!rawQuery.isEmpty()) {
            for (String part : rawQuery.split("&")) {
                if (part.isEmpty()) continue;
                int eq = part.indexOf('=');
                String key = eq >= 0 ? part.substring(0, eq) : part;
                if ("autoconnect".equals(key) || "resize".equals(key) || "view_only".equals(key)) {
                    continue;
                }
                if ("encrypt".equals(key) && eq >= 0) {
                    String val = part.substring(eq + 1);
                    if ("1".equals(val) || "true".equalsIgnoreCase(val)) {
                        kept.add("encrypt=0");
                        continue;
                    }
                }
                kept.add(part);
            }
        }
        kept.add("autoconnect=true");
        kept.add("resize=" + ("off".equals(resizeMode) ? "off" : "scale"));
        kept.add("view_only=" + (interactive ? "false" : "true"));
        return basePath + "?" + String.join("&", kept);
    }

    private void setRefreshBusy(boolean busy) {
        if (mRefreshButton == null) return;
        mRefreshButton.setAlpha(busy ? 0.5f : 1f);
        mRefreshButton.setEnabled(!busy);
    }

    private void refreshStatus() {
        if (mAgentId == null || mAgentId.isEmpty()) {
            mStatusError = Localize.t(this, "未指定 Bot", "No Bot specified");
            updateStatusBadge();
            return;
        }
        setRefreshBusy(true);
        mStatusError = null;
        if (!"connected".equals(mVncPhase) && !"reconnected".equals(mVncPhase)) {
            mVncPhase = "connecting";
        }
        updateStatusBadge();
        new Thread(() -> {
            try {
                JSONObject st = HostApiClient.getForeverBoxStatus(this, mAgentId);
                applyBoxStatus(st);
            } catch (Throwable t) {
                mMain.post(() -> {
                    if (mDestroyed) return;
                    setRefreshBusy(false);
                    mVncPhase = "error";
                    mStatusError = Localize.t(this, "读取状态失败: ", "Error: ") + t.getMessage();
                    updateStatusBadge();
                    Toast.makeText(this, mStatusError, Toast.LENGTH_SHORT).show();
                });
            }
        }).start();
    }

    private void ensureDesktop() {
        if (mAgentId == null || mAgentId.isEmpty()) {
            mStatusError = Localize.t(this, "未指定 Bot", "No Bot specified");
            updateStatusBadge();
            Toast.makeText(this, mStatusError, Toast.LENGTH_SHORT).show();
            return;
        }
        mBootButton.setEnabled(false);
        mBootButton.setAlpha(0.6f);
        setRefreshBusy(true);
        mBootRequested = true;
        mStatusError = null;
        mVncPhase = "connecting";
        updateStatusBadge();
        new Thread(() -> {
            try {
                JSONObject st = HostApiClient.ensureForeverBox(this, mAgentId);
                applyBoxStatus(st);
            } catch (Throwable t) {
                mMain.post(() -> {
                    if (mDestroyed) return;
                    mBootRequested = false;
                    mBootButton.setEnabled(true);
                    mBootButton.setAlpha(1f);
                    setRefreshBusy(false);
                    mVncPhase = "error";
                    mStatusError = Localize.t(this, "桌面启动失败: ", "Couldn't start desktop: ") + t.getMessage();
                    updateStatusBadge();
                    Toast.makeText(this, mStatusError, Toast.LENGTH_LONG).show();
                });
            }
        }).start();
    }

    private void applyBoxStatus(JSONObject st) {
        mMain.removeCallbacks(mPollRunnable);
        String state = UiChrome.jsonStr(st, "state");
        if (state.isEmpty()) state = "unknown";
        String vncUrl = UiChrome.jsonStr(st, "vncUrl");
        JSONArray windows = st.optJSONArray("windows");
        if (windows != null && windows.length() > 0) {
            JSONObject w0 = windows.optJSONObject(0);
            if (w0 != null) {
                int w = w0.optInt("width", 0);
                int h = w0.optInt("height", 0);
                if (w > 0 && h > 0) {
                    mRemoteWidth = w;
                    mRemoteHeight = h;
                }
            }
        }

        final String finalState = state;
        mMain.post(() -> {
            if (mDestroyed) return;
            setRefreshBusy(false);
            mBootButton.setEnabled(true);
            mBootButton.setAlpha(1f);
            boolean isRunning = "running".equalsIgnoreCase(finalState);
            boolean ready = isRunning && !vncUrl.isEmpty();
            mBootButton.setVisibility(ready ? View.GONE : View.VISIBLE);
            if (ready && mBootRequested) {
                mBootRequested = false;
                Toast.makeText(this, Localize.t(this, "桌面已就绪", "Desktop ready"), Toast.LENGTH_SHORT).show();
            }
            if (ready && mProxyPort <= 0) {
                mVncPhase = "error";
                mStatusError = Localize.t(this, "本地桌面代理启动失败，请重新打开此页面", "Local desktop proxy failed — reopen this screen");
                updateStatusBadge();
                Toast.makeText(this, mStatusError, Toast.LENGTH_LONG).show();
                return;
            }

            if (ready && mProxyPort > 0) {
                try {
                    String normalizedVncUrl = vncUrl.startsWith("//")
                            ? vncUrl.replaceFirst("^/+", "/")
                            : vncUrl;
                    URI u = URI.create(normalizedVncUrl);
                    String rawPath = u.getRawPath() != null ? u.getRawPath() : "/";
                    if (!isAllowedVncPath(rawPath, false)) {
                        mVncPhase = "error";
                        mStatusError = Localize.t(this, "桌面地址无效", "Invalid desktop URL");
                        updateStatusBadge();
                        Toast.makeText(this, mStatusError, Toast.LENGTH_SHORT).show();
                        return;
                    }
                    mStartPollCount = 0;
                    mVncOrigin = (u.getScheme() != null && u.getAuthority() != null)
                            ? (u.getScheme() + "://" + u.getAuthority())
                            : null;
                    String query = u.getRawQuery();
                    String pathAndQuery = rawPath
                            + (query != null && !query.isEmpty() ? "?" + query : "");
                    pathAndQuery = enforceVncQueryParams(pathAndQuery, mInteractive, mResizeMode);
                    String bootUrl = "http://127.0.0.1:" + mProxyPort + "/__gb_auth/"
                            + mLoopbackSecret + "?next=" + URLEncoder.encode(pathAndQuery, "UTF-8");
                    mSyncedOnConnect = false;
                    mStatusError = null;
                    mVncPhase = "connecting";
                    updateStatusBadge();
                    mWebView.loadUrl(bootUrl);
                } catch (Throwable t) {
                    mVncPhase = "error";
                    mStatusError = Localize.t(this, "桌面地址解析失败: ", "Desktop URL error: ") + t.getMessage();
                    updateStatusBadge();
                    Toast.makeText(this, mStatusError, Toast.LENGTH_SHORT).show();
                }
            } else if ("stopped".equalsIgnoreCase(finalState) && !mAutoBootAttempted && !mBootRequested) {
                mAutoBootAttempted = true;
                ensureDesktop();
            } else if ("starting".equalsIgnoreCase(finalState)
                    || "booting".equalsIgnoreCase(finalState)
                    || "initializing".equalsIgnoreCase(finalState)) {
                mVncPhase = "connecting";
                updateStatusBadge();
                if (mStartPollCount < 30) {
                    mStartPollCount++;
                    mMain.postDelayed(mPollRunnable, 2000L);
                } else {
                    mBootRequested = false;
                    mVncPhase = "error";
                    mStatusError = Localize.t(this,
                            "桌面启动超时，请点击刷新或重新启动",
                            "Desktop timed out — tap refresh or Boot again");
                    updateStatusBadge();
                }
            } else {
                mBootRequested = false;
                updateStatusBadge();
            }
        });
    }

    private static boolean isAllowedVncPath(String rawPath, boolean upgrade) {
        if (rawPath == null || rawPath.isEmpty() || rawPath.contains("\\")) return false;
        if (!rawPath.startsWith("/vnc/")) return false;
        String rest = rawPath.substring("/vnc/".length());
        String sub;
        if (rest.startsWith("desktop/")) {
            sub = rest.substring("desktop".length());
        } else if (rest.startsWith("fork/")) {
            sub = rest.substring("fork".length());
        } else {
            return false;
        }
        if (sub.contains("//")) return false;
        String[] parts = sub.split("/");
        for (String part : parts) {
            if (".".equals(part) || "..".equals(part)) return false;
        }
        if (upgrade) {
            return "/websockify".equals(sub);
        }
        return "/".equals(sub) || VNC_STATIC_SUFFIX_PATTERN.matcher(sub).matches();
    }

    private void startLoopbackProxy() {
        try {
            mProxySocket = new ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"));
            mProxyPort = mProxySocket.getLocalPort();
            mProxyRunning = true;
            new Thread(() -> {
                while (mProxyRunning) {
                    try {
                        Socket client = mProxySocket.accept();
                        new Thread(() -> handleProxyClient(client), "RokBotVncConn").start();
                    } catch (Throwable ignored) {
                        if (!mProxyRunning) break;
                    }
                }
            }, "RokBotVncProxy").start();
        } catch (Throwable t) {
            mProxyPort = -1;
            mVncPhase = "error";
            mStatusError = Localize.t(this, "本地桌面代理启动失败: ", "Local desktop proxy failed: ") + t.getMessage();
            updateStatusBadge();
        }
    }

    private void stopLoopbackProxy() {
        mProxyRunning = false;
        if (mProxySocket != null) {
            try { mProxySocket.close(); } catch (Throwable ignored) {}
            mProxySocket = null;
        }
    }

    private static void sendSimpleResponse(OutputStream out, int code, String reason, String extraHeaders) {
        try {
            String resp = "HTTP/1.1 " + code + " " + reason + "\r\n"
                    + "Content-Length: 0\r\n"
                    + "Cache-Control: no-store\r\n"
                    + "Connection: close\r\n"
                    + (extraHeaders != null ? extraHeaders : "")
                    + "\r\n";
            out.write(resp.getBytes(StandardCharsets.ISO_8859_1));
            out.flush();
        } catch (Throwable ignored) {}
    }

    private boolean isValidLoopbackSecret(String candidate) {
        if (candidate == null || candidate.isEmpty()) return false;
        return MessageDigest.isEqual(
                candidate.getBytes(StandardCharsets.UTF_8),
                mLoopbackSecret.getBytes(StandardCharsets.UTF_8)
        );
    }

    private void handleProxyClient(Socket client) {
        try (client) {
            client.setSoTimeout(30000);
            InputStream in = client.getInputStream();
            OutputStream out = client.getOutputStream();

            byte[] reqHeaderBytes = readHttpHeaderBlock(in, 32768);
            if (reqHeaderBytes == null || reqHeaderBytes.length == 0) return;

            String headerText = new String(reqHeaderBytes, StandardCharsets.ISO_8859_1);
            String[] lines = headerText.split("\r\n");
            if (lines.length == 0) return;

            String requestLine = lines[0];
            String[] reqParts = requestLine.split(" ");
            if (reqParts.length != 3) {
                sendSimpleResponse(out, 400, "Bad Request", null);
                return;
            }
            String method = reqParts[0].toUpperCase(Locale.US);
            String target = reqParts[1];
            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                sendSimpleResponse(out, 405, "Method Not Allowed", null);
                return;
            }
            if (!target.startsWith("/") || target.startsWith("//") || target.indexOf('\r') >= 0 || target.indexOf('\n') >= 0) {
                sendSimpleResponse(out, 403, "Forbidden", null);
                return;
            }

            if (target.startsWith("/__gb_auth/")) {
                if (!"GET".equals(method)) {
                    sendSimpleResponse(out, 405, "Method Not Allowed", null);
                    return;
                }
                int qIdx = target.indexOf('?');
                String authPath = qIdx >= 0 ? target.substring(0, qIdx) : target;
                String candidateSecret = authPath.substring("/__gb_auth/".length());
                if (!isValidLoopbackSecret(candidateSecret)) {
                    sendSimpleResponse(out, 403, "Forbidden", null);
                    return;
                }
                String nextTarget = "/";
                if (qIdx >= 0) {
                    String qs = target.substring(qIdx + 1);
                    for (String param : qs.split("&")) {
                        int eq = param.indexOf('=');
                        if (eq > 0 && "next".equals(param.substring(0, eq))) {
                            nextTarget = URLDecoder.decode(param.substring(eq + 1), "UTF-8");
                            break;
                        }
                    }
                }
                int nextQ = nextTarget.indexOf('?');
                String nextPath = nextQ >= 0 ? nextTarget.substring(0, nextQ) : nextTarget;
                if (!nextTarget.startsWith("/") || nextTarget.startsWith("//")
                        || nextTarget.indexOf('\r') >= 0 || nextTarget.indexOf('\n') >= 0
                        || !isAllowedVncPath(nextPath, false)) {
                    sendSimpleResponse(out, 403, "Forbidden", null);
                    return;
                }
                String headers = "Set-Cookie: gb_vnc_gate=" + mLoopbackSecret + "; Path=/; HttpOnly; SameSite=Lax\r\n"
                        + "Location: " + nextTarget + "\r\n";
                sendSimpleResponse(out, 302, "Found", headers);
                return;
            }

            boolean isUpgrade = false;
            boolean hasGateCookie = false;
            StringBuilder forwardedCookie = new StringBuilder();
            StringBuilder otherHeaders = new StringBuilder();

            for (int i = 1; i < lines.length; i++) {
                String line = lines[i];
                if (line.isEmpty()) continue;
                String lower = line.toLowerCase(Locale.US);
                if (lower.startsWith("host:")) continue;
                if (lower.startsWith("origin:")) continue;
                if (lower.startsWith("authorization:")) continue;
                if (lower.startsWith("cookie:")) {
                    String rawCookie = line.substring("cookie:".length()).trim();
                    for (String pair : rawCookie.split(";")) {
                        String trimmed = pair.trim();
                        if (trimmed.isEmpty()) continue;
                        if (trimmed.startsWith("gb_vnc_gate=")) {
                            String val = trimmed.substring("gb_vnc_gate=".length());
                            if (isValidLoopbackSecret(val)) {
                                hasGateCookie = true;
                            }
                        } else {
                            if (forwardedCookie.length() > 0) forwardedCookie.append("; ");
                            forwardedCookie.append(trimmed);
                        }
                    }
                    continue;
                }
                if (lower.startsWith("connection:")) {
                    if (lower.contains("upgrade")) isUpgrade = true;
                    else continue;
                }
                if (lower.startsWith("upgrade:")) isUpgrade = true;
                otherHeaders.append(line).append("\r\n");
            }

            if (!hasGateCookie) {
                sendSimpleResponse(out, 403, "Forbidden", null);
                return;
            }
            if (isUpgrade && !"GET".equals(method)) {
                sendSimpleResponse(out, 405, "Method Not Allowed", null);
                return;
            }
            int qIdx = target.indexOf('?');
            String rawPath = qIdx >= 0 ? target.substring(0, qIdx) : target;
            if (!isAllowedVncPath(rawPath, isUpgrade)) {
                sendSimpleResponse(out, 403, "Forbidden", null);
                return;
            }

            String server = HostApiClient.resolveServer(this);
            String token = Storage.getToken(this);
            if (server == null || server.isEmpty() || token == null || token.isEmpty()) {
                sendSimpleResponse(out, 503, "Service Unavailable", null);
                return;
            }

            URI targetUri = URI.create(server);
            boolean tls = "https".equalsIgnoreCase(targetUri.getScheme());
            int port = targetUri.getPort() != -1 ? targetUri.getPort() : (tls ? 443 : 80);
            String hostHeader = targetUri.getHost() + ((tls && port == 443) || (!tls && port == 80) ? "" : ":" + port);
            String originHeader = (mVncOrigin != null && !mVncOrigin.isEmpty())
                    ? mVncOrigin
                    : (targetUri.getScheme() + "://" + hostHeader);

            StringBuilder rebuilt = new StringBuilder();
            rebuilt.append(requestLine).append("\r\n");
            rebuilt.append(otherHeaders);
            if (forwardedCookie.length() > 0) {
                rebuilt.append("Cookie: ").append(forwardedCookie).append("\r\n");
            }
            rebuilt.append("Host: ").append(hostHeader).append("\r\n");
            rebuilt.append("Origin: ").append(originHeader).append("\r\n");
            rebuilt.append("Authorization: Bearer ").append(token).append("\r\n");
            if (!isUpgrade) {
                rebuilt.append("Connection: close\r\n");
            } else {
                client.setSoTimeout(0);
            }
            rebuilt.append("\r\n");

            Socket upstream;
            if (tls) {
                SSLSocket ssl = (SSLSocket) SSLSocketFactory.getDefault().createSocket(targetUri.getHost(), port);
                SSLParameters params = ssl.getSSLParameters();
                params.setEndpointIdentificationAlgorithm("HTTPS");
                ssl.setSSLParameters(params);
                ssl.startHandshake();
                upstream = ssl;
            } else {
                upstream = new Socket(targetUri.getHost(), port);
            }
            boolean sentResponseHeaders = false;
            try (upstream) {
                if (isUpgrade) upstream.setSoTimeout(0);
                OutputStream upOut = upstream.getOutputStream();
                InputStream upIn = upstream.getInputStream();
                upOut.write(rebuilt.toString().getBytes(StandardCharsets.ISO_8859_1));
                upOut.flush();

                byte[] upHeaders = readHttpHeaderBlock(upIn, 65536);
                if (upHeaders != null && upHeaders.length > 0) {
                    String upHeaderStr = new String(upHeaders, StandardCharsets.ISO_8859_1);
                    String rewrittenUp = rewriteResponseHeaders(upHeaderStr);
                    out.write(rewrittenUp.getBytes(StandardCharsets.ISO_8859_1));
                    out.flush();
                    sentResponseHeaders = true;
                }

                if (isUpgrade) {
                    Thread t1 = new Thread(() -> pipe(in, upOut), "VncUp");
                    t1.start();
                    pipe(upIn, out);
                    try { t1.join(500); } catch (InterruptedException ignored) {}
                } else {
                    pipe(upIn, out);
                }
            } catch (Throwable upstreamErr) {
                if (!sentResponseHeaders) {
                    sendSimpleResponse(out, 502, "Bad Gateway", null);
                }
            }
        } catch (Throwable ignored) {}
    }

    private static byte[] readHttpHeaderBlock(InputStream in, int maxBytes) throws Exception {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int state = 0;
        while (buf.size() < maxBytes) {
            int b = in.read();
            if (b == -1) break;
            buf.write(b);
            if ((state == 0 && b == '\r') || (state == 2 && b == '\r')) {
                state++;
            } else if ((state == 1 && b == '\n') || (state == 3 && b == '\n')) {
                state++;
                if (state == 4) break;
            } else {
                state = (b == '\r') ? 1 : 0;
            }
        }
        return buf.toByteArray();
    }

    private static String rewriteResponseHeaders(String rawHeaderBlock) {
        String trimmed = rawHeaderBlock.endsWith("\r\n\r\n")
                ? rawHeaderBlock.substring(0, rawHeaderBlock.length() - 4)
                : rawHeaderBlock;
        String[] respLines = trimmed.split("\r\n");
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < respLines.length; i++) {
            String line = respLines[i];
            if (line.regionMatches(true, 0, "set-cookie:", 0, "set-cookie:".length())) {
                line = SECURE_ATTR_PATTERN.matcher(line).replaceAll("");
                line = DOMAIN_ATTR_PATTERN.matcher(line).replaceAll("");
            }
            out.append(line).append("\r\n");
        }
        out.append("\r\n");
        return out.toString();
    }

    private static void pipe(InputStream src, OutputStream dst) {
        byte[] buf = new byte[8192];
        try {
            int n;
            while ((n = src.read(buf)) != -1) {
                dst.write(buf, 0, n);
                dst.flush();
            }
        } catch (Throwable ignored) {}
    }
}
