package gh.voicefinance.app;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * Lets the phone's camera app save one bill photo into our private cache (BillScan). Not
 * exported: only an app we grant a single photo's address to can write it, and only that file.
 */
public class PhotoProvider extends ContentProvider {
    static final String AUTHORITY = "gh.voicefinance.app.photos";

    static Uri uriFor(Context c, File photo) {
        return new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(photo.getName()).build();
    }

    private File fileFor(Uri uri) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        if (name == null || !name.matches("bill[0-9A-Za-z_-]*\\.jpg")) throw new FileNotFoundException();
        File f = new File(new File(getContext().getCacheDir(), "scan"), name);
        if (!f.exists()) throw new FileNotFoundException();
        return f;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(fileFor(uri), ParcelFileDescriptor.parseMode(mode));
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return "image/jpeg"; }
    @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) { return null; }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
