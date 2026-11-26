package io.github.echomusic.android;

import android.app.DownloadManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebSettings settings = this.bridge.getWebView().getSettings();
            // Allow automatic queue track transitions & Personal FM playback in background
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            this.bridge.getWebView().addJavascriptInterface(new EchoAndroidBridge(), "EchoAndroidBridge");
        }
    }

    private class EchoAndroidBridge {
        @JavascriptInterface
        public boolean openDownloadFolder(String relativePath) {
            try {
                String encodedPath = Uri.encode(relativePath == null ? "Documents/EchoMusic" : relativePath);
                Uri docUri = Uri.parse(
                    "content://com.android.externalstorage.documents/document/primary%3A" + encodedPath
                );
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(docUri, "vnd.android.document/directory");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (intent.resolveActivity(getPackageManager()) != null) {
                    startActivity(intent);
                    return true;
                }
            } catch (Exception ignored) {
                // fallback to system Downloads view
            }

            try {
                Intent fallback = new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (fallback.resolveActivity(getPackageManager()) != null) {
                    startActivity(fallback);
                    return true;
                }
            } catch (Exception ignored) {
                // let JS fallback to Capacitor Share
            }

            return false;
        }
    }
}
