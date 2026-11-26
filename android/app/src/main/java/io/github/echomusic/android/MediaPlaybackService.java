package io.github.echomusic.android;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MediaPlaybackService extends Service {
    public static final String CHANNEL_ID = "androgou_media_playback";
    public static final int NOTIFICATION_ID = 1001;

    public static final String ACTION_UPDATE = "io.github.echomusic.android.ACTION_UPDATE";
    public static final String ACTION_PREV = "io.github.echomusic.android.ACTION_PREV";
    public static final String ACTION_PLAY_PAUSE = "io.github.echomusic.android.ACTION_PLAY_PAUSE";
    public static final String ACTION_NEXT = "io.github.echomusic.android.ACTION_NEXT";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_ALBUM = "album";
    public static final String EXTRA_COVER = "cover";
    public static final String EXTRA_IS_PLAYING = "isPlaying";
    public static final String EXTRA_DURATION_MS = "durationMs";
    public static final String EXTRA_POSITION_MS = "positionMs";

    private MediaSession mediaSession;
    private final ExecutorService artExecutor = Executors.newSingleThreadExecutor();

    private String currentTitle = "安狗音乐";
    private String currentArtist = "酷狗概念版";
    private String currentAlbum = "安狗音乐";
    private String currentCoverUrl = "";
    private Bitmap currentCoverBitmap = null;
    private boolean currentIsPlaying = false;
    private long currentDurationMs = 0L;
    private long currentPositionMs = 0L;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        initMediaSession();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "安狗音乐播放控制",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("在锁屏、通知栏和状态栏显示正在播放的音乐控制卡片");
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void initMediaSession() {
        mediaSession = new MediaSession(this, "AndroGouMediaSession");
        mediaSession.setFlags(
            MediaSession.FLAG_HANDLES_MEDIA_BUTTONS |
            MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                MainActivity.dispatchMediaAction("play", 0);
            }

            @Override
            public void onPause() {
                MainActivity.dispatchMediaAction("pause", 0);
            }

            @Override
            public void onSkipToNext() {
                MainActivity.dispatchMediaAction("next", 0);
            }

            @Override
            public void onSkipToPrevious() {
                MainActivity.dispatchMediaAction("prev", 0);
            }

            @Override
            public void onSeekTo(long pos) {
                MainActivity.dispatchMediaAction("seek", pos);
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_STICKY;

        String action = intent.getAction();
        if (ACTION_PREV.equals(action)) {
            MainActivity.dispatchMediaAction("prev", 0);
            return START_STICKY;
        } else if (ACTION_PLAY_PAUSE.equals(action)) {
            MainActivity.dispatchMediaAction(currentIsPlaying ? "pause" : "play", 0);
            return START_STICKY;
        } else if (ACTION_NEXT.equals(action)) {
            MainActivity.dispatchMediaAction("next", 0);
            return START_STICKY;
        }

        String title = intent.getStringExtra(EXTRA_TITLE);
        String artist = intent.getStringExtra(EXTRA_ARTIST);
        String album = intent.getStringExtra(EXTRA_ALBUM);
        String cover = intent.getStringExtra(EXTRA_COVER);

        if (title != null && !title.isEmpty()) currentTitle = title;
        if (artist != null) currentArtist = artist;
        if (album != null) currentAlbum = album;
        currentIsPlaying = intent.getBooleanExtra(EXTRA_IS_PLAYING, false);
        currentDurationMs = intent.getLongExtra(EXTRA_DURATION_MS, 0L);
        currentPositionMs = intent.getLongExtra(EXTRA_POSITION_MS, 0L);

        boolean coverChanged = cover != null && !cover.equals(currentCoverUrl);
        if (coverChanged) {
            currentCoverUrl = cover;
            currentCoverBitmap = null;
            fetchCoverAsync(cover);
        }

        updateSessionAndNotification();
        return START_STICKY;
    }

    private void fetchCoverAsync(final String urlStr) {
        if (urlStr == null || !(urlStr.startsWith("http://") || urlStr.startsWith("https://"))) {
            return;
        }
        artExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(6000);
                conn.setInstanceFollowRedirects(true);
                conn.connect();
                try (InputStream is = conn.getInputStream()) {
                    Bitmap bmp = BitmapFactory.decodeStream(is);
                    if (bmp != null && urlStr.equals(currentCoverUrl)) {
                        currentCoverBitmap = bmp;
                        updateSessionAndNotification();
                    }
                }
            } catch (Exception ignored) {
                // fallback to app icon
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private void updateSessionAndNotification() {
        if (mediaSession == null) return;

        MediaMetadata.Builder meta = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, currentAlbum)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, Math.max(0L, currentDurationMs));

        if (currentCoverBitmap != null) {
            meta.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, currentCoverBitmap);
        }
        mediaSession.setMetadata(meta.build());

        long supportedActions =
            PlaybackState.ACTION_PLAY |
            PlaybackState.ACTION_PAUSE |
            PlaybackState.ACTION_PLAY_PAUSE |
            PlaybackState.ACTION_SKIP_TO_NEXT |
            PlaybackState.ACTION_SKIP_TO_PREVIOUS |
            PlaybackState.ACTION_SEEK_TO;

        PlaybackState state = new PlaybackState.Builder()
            .setActions(supportedActions)
            .setState(
                currentIsPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                Math.max(0L, currentPositionMs),
                currentIsPlaying ? 1.0f : 0.0f
            )
            .build();
        mediaSession.setPlaybackState(state);

        Notification notification = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception ignored) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, notification);
            }
        }
    }

    private PendingIntent serviceActionIntent(String action, int requestCode) {
        Intent i = new Intent(this, MediaPlaybackService.class);
        i.setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getService(this, requestCode, i, flags);
    }

    private Notification buildNotification() {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentPi = PendingIntent.getActivity(this, 0, launchIntent, piFlags);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        Notification.Action prevAction = new Notification.Action.Builder(
            android.R.drawable.ic_media_previous,
            "上一首",
            serviceActionIntent(ACTION_PREV, 101)
        ).build();

        Notification.Action playPauseAction = new Notification.Action.Builder(
            currentIsPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
            currentIsPlaying ? "暂停" : "播放",
            serviceActionIntent(ACTION_PLAY_PAUSE, 102)
        ).build();

        Notification.Action nextAction = new Notification.Action.Builder(
            android.R.drawable.ic_media_next,
            "下一首",
            serviceActionIntent(ACTION_NEXT, 103)
        ).build();

        builder
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(currentTitle)
            .setContentText(currentArtist)
            .setSubText(currentAlbum)
            .setContentIntent(contentPi)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(currentIsPlaying)
            .setOnlyAlertOnce(true)
            .addAction(prevAction)
            .addAction(playPauseAction)
            .addAction(nextAction)
            .setStyle(
                new Notification.MediaStyle()
                    .setMediaSession(mediaSession.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2)
            );

        if (currentCoverBitmap != null) {
            builder.setLargeIcon(currentCoverBitmap);
        }

        return builder.build();
    }

    @Override
    public void onDestroy() {
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        artExecutor.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
