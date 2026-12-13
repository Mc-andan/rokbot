package dev.rokbot.nativeapp;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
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
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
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

    private String mAgentId;
    private String mAgentName;
    private boolean mInteractive = false;
    private String mResizeMode = "scale";
    private boolean mIsLandscape = false;
    private boolean mKeyboardVisible = false;

    private String mVncPhase = "connecting";
    private String mStatusError = null;
    private int mRemoteWidth = 0;
    private int mRemoteHeight = 0;
    private boolean mSyncedOnConnect = false;

    private volatile String mVncOrigin = null;
    private final String mLoopbackSecret = generateLoopbackSecret();

    private TextView mTitleLabel;
    private TextView mStatusBadge;
    private TextView mBootButton;
    private TextView mControlToggleButton;
    private TextView mWatchModePill;
    private TextView mRefreshButton;
    private TextView mKeyboardDockBtn;
    private TextView mClipboardDockBtn;
    private TextView mScaleDockBtn;
    private TextView mOrientationDockBtn;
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

        buildUi();
        startLoopbackProxy();
        refreshStatus();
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
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(COLOR_BG_BAR);

        // 1. Top Workstation Bar (#111827)
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(COLOR_BG_BAR);
        topBar.setPadding(dp(10), dp(8), dp(10), dp(8));

        TextView backBtn = makeCircleGlyphButton("←", "back_computer_button", v -> finish());
        topBar.addView(backBtn);

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams titleColLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        titleColLp.leftMargin = dp(10);
        titleColLp.rightMargin = dp(8);
        titleCol.setLayoutParams(titleColLp);

        mTitleLabel = new TextView(this);
        mTitleLabel.setText(Localize.t(this, mAgentName + " 的云电脑", mAgentName + "'s Cloud Computer"));
        mTitleLabel.setTextColor(COLOR_TEXT_PRIMARY);
        mTitleLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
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
        topBar.addView(titleCol);

        mBootButton = makeActionPill(Localize.t(this, "启动桌面", "Boot"), COLOR_ACCENT_BLUE, COLOR_ACCENT_BLUE, COLOR_TEXT_PRIMARY, v -> ensureDesktop());
        mBootButton.setVisibility(View.GONE);
        LinearLayout.LayoutParams bootLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bootLp.rightMargin = dp(6);
        topBar.addView(mBootButton, bootLp);

        mControlToggleButton = makeActionPill("", COLOR_ACCENT_BLUE, COLOR_ACCENT_BLUE, COLOR_TEXT_PRIMARY, v -> toggleControlMode());
        mControlToggleButton.setContentDescription("toggle_control_button");
        LinearLayout.LayoutParams toggleLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        toggleLp.rightMargin = dp(6);
        topBar.addView(mControlToggleButton, toggleLp);

        mRefreshButton = makeCircleGlyphButton("↻", "refresh_computer_button", v -> refreshStatus());
        topBar.addView(mRefreshButton);

        root.addView(topBar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(makeHairline());

        // 2. Center Viewport Stage (#0B1120)
        FrameLayout stage = new FrameLayout(this);
        stage.setBackgroundColor(COLOR_BG_ROOT);

        mWebView = new WebView(this);
        mWebView.setBackgroundColor(COLOR_BG_ROOT);
        WebSettings ws = mWebView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        ws.setSupportZoom(true);
        ws.setBuiltInZoomControls(true);
        ws.setDisplayZoomControls(false);
        ws.setLoadWithOverviewMode(true);
        ws.setUseWideViewPort(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(mWebView, true);
        mWebView.addJavascriptInterface(new RokBotVncJsBridge(), "RokBotVncBridge");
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
        stage.addView(mWebView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // Floating centered Watch-mode pill
        mWatchModePill = new TextView(this);
        mWatchModePill.setText(Localize.t(this, "正在观看 · 点击右上角「接管控制」操作", "Watching · Tap 'Take Control' to operate"));
        mWatchModePill.setTextColor(COLOR_TEXT_PRIMARY);
        mWatchModePill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        mWatchModePill.setTypeface(Typeface.DEFAULT_BOLD);
        mWatchModePill.setPadding(dp(14), dp(8), dp(14), dp(8));
        mWatchModePill.setBackground(roundRect(0xE60F172A, dp(20), COLOR_BORDER, Math.max(1, dp(1))));
        mWatchModePill.setSingleLine(true);
        mWatchModePill.setEllipsize(TextUtils.TruncateAt.END);
        mWatchModePill.setContentDescription("watch_mode_pill");
        mWatchModePill.setOnClickListener(v -> setInteractiveMode(true, false));
        FrameLayout.LayoutParams pillLp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        pillLp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        pillLp.bottomMargin = dp(14);
        pillLp.leftMargin = dp(16);
        pillLp.rightMargin = dp(16);
        stage.addView(mWatchModePill, pillLp);

        root.addView(stage, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        // 3. Collapsible Dark Input & Quick-Key Bar (right above bottom dock)
        mKeyboardBar = buildKeyboardBar();
        mKeyboardBar.setVisibility(View.GONE);
        root.addView(mKeyboardBar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        // 4. Bottom Workstation Control Dock (#111827)
        root.addView(makeHairline());
        LinearLayout bottomDock = buildBottomDock();
        root.addView(bottomDock, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        setContentView(root);
        applyDarkWorkstationInsets(root);
        updateControlChrome();
        updateDockButtons();
        updateStatusBadge();
    }

    private LinearLayout buildKeyboardBar() {
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.VERTICAL);
        bar.setBackgroundColor(COLOR_BG_BAR);
        bar.addView(makeHairline());

        LinearLayout inner = new LinearLayout(this);
        inner.setOrientation(LinearLayout.VERTICAL);
        inner.setPadding(dp(10), dp(8), dp(10), dp(8));

        HorizontalScrollView chipScroll = new HorizontalScrollView(this);
        chipScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout chipRow = new LinearLayout(this);
        chipRow.setOrientation(LinearLayout.HORIZONTAL);
        chipRow.setGravity(Gravity.CENTER_VERTICAL);

        chipRow.addView(makeQuickKeyChip("Esc", v -> sendRemoteKey("Escape", "Escape", false, false, false, false)));
        chipRow.addView(makeQuickKeyChip("Tab", v -> sendRemoteKey("Tab", "Tab", false, false, false, false)));
        chipRow.addView(makeQuickKeyChip("Enter", v -> sendRemoteKey("Enter", "Enter", false, false, false, false)));
        chipRow.addView(makeQuickKeyChip("⌫", v -> sendRemoteKey("Backspace", "Backspace", false, false, false, false)));
        chipRow.addView(makeQuickKeyChip("Ctrl+C", v -> sendRemoteKey("c", "KeyC", true, false, false, false)));
        chipRow.addView(makeQuickKeyChip("Ctrl+V", v -> sendRemoteKey("v", "KeyV", true, false, false, false)));
        chipRow.addView(makeQuickKeyChip("Ctrl+Alt+Del", v -> sendCtrlAltDel()));

        chipScroll.addView(chipRow);
        LinearLayout.LayoutParams chipLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        chipLp.bottomMargin = dp(8);
        inner.addView(chipScroll, chipLp);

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
        LinearLayout.LayoutParams inputLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        inputLp.rightMargin = dp(8);
        inputRow.addView(mTextInput, inputLp);

        TextView sendBtn = makeActionPill(Localize.t(this, "发送", "Send"), COLOR_ACCENT_BLUE, COLOR_ACCENT_BLUE, COLOR_TEXT_PRIMARY, v -> sendTypedInput());
        inputRow.addView(sendBtn);

        inner.addView(inputRow);
        bar.addView(inner);
        return bar;
    }

    private LinearLayout buildBottomDock() {
        LinearLayout dock = new LinearLayout(this);
        dock.setOrientation(LinearLayout.HORIZONTAL);
        dock.setGravity(Gravity.CENTER_VERTICAL);
        dock.setBackgroundColor(COLOR_BG_BAR);
        dock.setPadding(dp(8), dp(6), dp(8), dp(8));

        mKeyboardDockBtn = makeDockButton(Localize.t(this, "⌨ 键盘", "⌨ Keys"), v -> toggleKeyboardBar());
        mClipboardDockBtn = makeDockButton(Localize.t(this, "📋 剪贴板", "📋 Clipboard"), v -> openClipboardPrompt());
        mScaleDockBtn = makeDockButton("", v -> toggleResizeMode());
        mOrientationDockBtn = makeDockButton("", v -> toggleOrientation());

        dock.addView(mKeyboardDockBtn);
        dock.addView(mClipboardDockBtn);
        dock.addView(mScaleDockBtn);
        dock.addView(mOrientationDockBtn);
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
    private void applyDarkWorkstationInsets(View root) {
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
                    v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                    return WindowInsets.CONSUMED;
                });
                root.requestApplyInsets();
            } else {
                int resId = getResources().getIdentifier("status_bar_height", "dimen", "android");
                int topFallback = resId > 0 ? getResources().getDimensionPixelSize(resId) : dp(28);
                root.setPadding(0, topFallback, 0, 0);
            }
        } catch (Throwable ignored) {}
    }

    private void updateControlChrome() {
        if (mControlToggleButton != null) {
            if (mInteractive) {
                mControlToggleButton.setText(Localize.t(this, "交还给 Bot", "Hand back"));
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
        updateStatusBadge();
    }

    private void updateDockButtons() {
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
                    ? Localize.t(this, "已接管", "Controlling")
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

    private void syncBridgeState() {
        try {
            execVncCommand(new JSONObject()
                    .put("rokbotVncCmd", "setViewOnly")
                    .put("value", !mInteractive));
            execVncCommand(new JSONObject()
                    .put("rokbotVncCmd", "setResizeMode")
                    .put("mode", mResizeMode));
            if (mInteractive) {
                execVncCommand(new JSONObject().put("rokbotVncCmd", "focus"));
            }
        } catch (Throwable ignored) {}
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
            mTextInput.requestFocus();
            if (imm != null) {
                imm.showSoftInput(mTextInput, InputMethodManager.SHOW_IMPLICIT);
            }
        } else {
            if (imm != null) {
                imm.hideSoftInputFromWindow(mTextInput.getWindowToken(), 0);
            }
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
        wrap.setPadding(dp(18), dp(12), dp(18), dp(4));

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
                .setTitle(Localize.t(this, "发送到远程剪贴板", "Send to Remote Clipboard"))
                .setView(wrap)
                .setPositiveButton(Localize.t(this, "发送", "Send"), (d, which) -> {
                    String txt = edit.getText() != null ? edit.getText().toString() : "";
                    try {
                        execVncCommand(new JSONObject()
                                .put("rokbotVncCmd", "sendClipboard")
                                .put("text", txt));
                        Toast.makeText(this, Localize.t(this, "已推送到远程剪贴板", "Sent to remote clipboard"), Toast.LENGTH_SHORT).show();
                    } catch (Throwable ignored) {}
                })
                .setNegativeButton(Localize.t(this, "取消", "Cancel"), null)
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
        resetWebViewZoom();
    }

    private void resetWebViewZoom() {
        if (mWebView == null) return;
        try {
            mWebView.setInitialScale(0);
            for (int i = 0; i < 20 && mWebView.canZoomOut(); i++) {
                if (!mWebView.zoomOut()) break;
            }
            mWebView.scrollTo(0, 0);
            mWebView.evaluateJavascript("window.dispatchEvent(new Event('resize'));", null);
        } catch (Throwable ignored) {}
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
                    if (("connected".equals(phase) || "reconnected".equals(phase)) && !mSyncedOnConnect) {
                        mSyncedOnConnect = true;
                        if (hasViewOnly && bridgeViewOnly != !mInteractive) {
                            syncBridgeState();
                        }
                    }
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
