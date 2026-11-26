package io.github.echomusic.android;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.lang.ref.WeakReference;

public class MainActivity extends BridgeActivity {
    private static WeakReference<MainActivity> activeInstance = new WeakReference<>(null);

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = new WeakReference<>(this);

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebSettings settings = this.bridge.getWebView().getSettings();
            // Allow automatic queue track transitions & Personal FM playback in background
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            this.bridge.getWebView().addJavascriptInterface(new EchoAndroidBridge(), "EchoAndroidBridge");
        }

        // Request POST_NOTIFICATIONS on Android 13+ (MIUI / HyperOS) so lock-screen & status-bar media controls work
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 2001);
            }
        }
    }

    @Override
    public void onDestroy() {
        if (activeInstance.get() == this) {
            activeInstance.clear();
        }
        super.onDestroy();
    }

    public static void dispatchMediaAction(final String action, final long valueMs) {
        final MainActivity activity = activeInstance.get();
        if (activity == null || activity.bridge == null) return;
        final WebView webView = activity.bridge.getWebView();
        if (webView == null) return;

        activity.runOnUiThread(() -> {
            String js = "window.__androgouMediaAction && window.__androgouMediaAction('"
                + action + "', " + valueMs + ");";
            webView.evaluateJavascript(js, null);
        });
    }

    private class EchoAndroidBridge {
        @JavascriptInterface
        public void updateMediaState(
            String title,
            String artist,
            String album,
            String coverUrl,
            boolean isPlaying,
            long durationMs,
            long positionMs
        ) {
            try {
                Intent serviceIntent = new Intent(MainActivity.this, MediaPlaybackService.class);
                serviceIntent.setAction(MediaPlaybackService.ACTION_UPDATE);
                serviceIntent.putExtra(MediaPlaybackService.EXTRA_TITLE, title);
                serviceIntent.putExtra(MediaPlaybackService.EXTRA_ARTIST, artist);
                serviceIntent.putExtra(MediaPlaybackService.EXTRA_ALBUM, album);
                serviceIntent.putExtra(MediaPlaybackService.EXTRA_COVER, coverUrl);
                serviceIntent.putExtra(MediaPlaybackService.EXTRA_IS_PLAYING, isPlaying);
                serviceIntent.putExtra(MediaPlaybackService.EXTRA_DURATION_MS, durationMs);
                serviceIntent.putExtra(MediaPlaybackService.EXTRA_POSITION_MS, positionMs);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(serviceIntent);
                } else {
                    startService(serviceIntent);
                }
            } catch (Exception ignored) {
                // ignore if background service restricted
            }
        }

        @JavascriptInterface
        public boolean openDownloadFolder(String relativePath) {
            final String cleanPath =
                (relativePath == null || relativePath.trim().isEmpty())
                    ? "Documents/EchoMusic"
                    : relativePath.replaceFirst("^/+", "");

            final Uri docUri = DocumentsContract.buildDocumentUri(
                "com.android.externalstorage.documents",
                "primary:" + cleanPath
            );

            // 1. Open exact folder via DocumentsContract document URI
            try {
                Intent viewDoc = new Intent(Intent.ACTION_VIEW);
                viewDoc.setDataAndType(docUri, DocumentsContract.Document.MIME_TYPE_DIR);
                viewDoc.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(viewDoc);
                return true;
            } catch (Exception ignored) {
                // try next strategy
            }

            // 2. Open exact folder via OEM File Manager resource/folder URI
            try {
                Intent folderIntent = new Intent(Intent.ACTION_VIEW);
                folderIntent.setDataAndType(docUri, "resource/folder");
                folderIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(folderIntent);
                return true;
            } catch (Exception ignored) {
                // try next strategy
            }

            // 3. Universal Android 8-15: open system file browser directly at Documents/EchoMusic
            try {
                Intent treeIntent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    treeIntent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, docUri);
                }
                treeIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(treeIntent);
                return true;
            } catch (Exception ignored) {
                // fall back to JS Share / copy path
            }

            return false;
        }
    }
}
