package gh.voicefinance.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.provider.MediaStore;

import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import java.io.File;

/**
 * "Scan a bill": the person takes a photo of a bill (or picks one) and the words on it are read
 * on the phone with Google's free on-device text recognition. Only the words go back to the page;
 * the photo is never sent anywhere and is deleted from the app's cache straight away.
 */
final class BillScan {
    static final int REQUEST = 4311;

    interface Done {
        /** text null: cancelled or nothing readable. */
        void done(String id, String text, String error);
    }

    private final Activity activity;
    private final Done done;
    private String id;
    private File photo;

    BillScan(Activity activity, Done done) {
        this.activity = activity;
        this.done = done;
    }

    void start(String id) {
        this.id = id;
        // Camera (full-size photo into our cache) or a picture already on the phone.
        Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        Intent[] extra = new Intent[0];
        try {
            File dir = new File(activity.getCacheDir(), "scan");
            dir.mkdirs();
            photo = File.createTempFile("bill", ".jpg", dir);
            Uri out = PhotoProvider.uriFor(activity, photo);
            camera.putExtra(MediaStore.EXTRA_OUTPUT, out);
            camera.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (camera.resolveActivity(activity.getPackageManager()) != null) extra = new Intent[] {camera};
        } catch (Exception e) {
            photo = null;
        }
        Intent pick = new Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
        Intent chooser = Intent.createChooser(pick, "Photo of the bill");
        chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, extra);
        try {
            activity.startActivityForResult(chooser, REQUEST);
        } catch (Exception e) {
            finish(null, "unavailable");
        }
    }

    boolean onResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != REQUEST) return false;
        if (resultCode != Activity.RESULT_OK) {
            finish(null, "cancelled");
            return true;
        }
        Uri picked = data != null ? data.getData() : null;
        Uri source = picked != null ? picked : (photo != null && photo.length() > 0 ? Uri.fromFile(photo) : null);
        if (source == null) {
            finish(null, "cancelled");
            return true;
        }
        try {
            InputImage image = InputImage.fromFilePath(activity, source);
            TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
                .process(image)
                .addOnSuccessListener(text -> {
                    String words = text.getText();
                    if (words.length() > 4000) words = words.substring(0, 4000);
                    finish(words.trim().isEmpty() ? null : words, words.trim().isEmpty() ? "unreadable" : null);
                })
                .addOnFailureListener(e -> finish(null, "unreadable"));
        } catch (Exception e) {
            finish(null, "unreadable");
        }
        return true;
    }

    private void finish(String text, String error) {
        if (photo != null) {
            //noinspection ResultOfMethodCallIgnored
            photo.delete();
            photo = null;
        }
        String which = id;
        id = null;
        if (which != null) done.done(which, text, error);
    }
}
