import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ImagePlus, Loader2, Star, Trash2, UploadCloud } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { supabase } from '@/lib/supabase';

const GOLD = '#C9A84C';
const ACCEPT = 'image/jpeg,image/png,image/webp,image/avif';
const MAX_BYTES = 10 * 1024 * 1024;

const isConfigured = () => Boolean(supabase);

/**
 * Photographs for a listing.
 *
 * The browser asks the API for a one-use signed URL, uploads straight to
 * Supabase Storage with it, and keeps the returned public URL in the form. The
 * form is only saved when the operator presses save, so an upload can be
 * abandoned without leaving a half-edited listing behind.
 */
export default function ImageUploader({ itemType, itemId, cover, gallery = [], onChange }) {
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef(null);

  const galleryList = Array.isArray(gallery) ? gallery : [];
  const disabled = !itemId;

  const upload = async files => {
    if (disabled) { setError('Save the listing first, then add photographs.'); return; }
    const accepted = [...files].filter(file => {
      if (!ACCEPT.split(',').includes(file.type)) { setError('Only JPEG, PNG, WebP or AVIF photographs can be uploaded.'); return false; }
      if (file.size > MAX_BYTES) { setError(`${file.name} is larger than 10MB.`); return false; }
      return true;
    });
    if (!accepted.length) return;

    setError('');
    setUploading(accepted.length);

    let nextCover = cover || '';
    const nextGallery = [...galleryList];

    for (const file of accepted) {
      try {
        const response = await base44.functions.invoke('catalogueMedia', {
          item_type: itemType,
          item_id: itemId,
          file_name: file.name,
          content_type: file.type,
          size: file.size,
        });
        const prepared = response?.data;
        if (!prepared?.path || !prepared?.token) throw new Error('The upload could not be prepared.');
        const { error: uploadError } = await supabase.storage
          .from(prepared.bucket || 'catalogue-media')
          .uploadToSignedUrl(prepared.path, prepared.token, file, { contentType: file.type });
        if (uploadError) throw uploadError;
        const url = prepared.publicUrl;
        if (!url) throw new Error('The uploaded photograph has no public address.');
        if (!nextCover) nextCover = url;
        else nextGallery.push(url);
      } catch (err) {
        setError(err?.message || 'That photograph could not be uploaded.');
      } finally {
        setUploading(current => Math.max(0, current - 1));
      }
    }

    onChange({ image_url: nextCover, gallery: nextGallery });
  };

  const remove = url => {
    if (url === cover) {
      const [next, ...rest] = galleryList;
      onChange({ image_url: next || '', gallery: rest });
      return;
    }
    onChange({ image_url: cover, gallery: galleryList.filter(item => item !== url) });
  };

  const makeCover = url => onChange({ image_url: url, gallery: galleryList.filter(item => item !== url) });

  const move = (url, direction) => {
    const index = galleryList.indexOf(url);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= galleryList.length) return;
    const next = [...galleryList];
    [next[index], next[target]] = [next[target], next[index]];
    onChange({ image_url: cover, gallery: next });
  };

  const images = [
    ...(cover ? [{ url: cover, isCover: true }] : []),
    ...galleryList.filter(url => url && url !== cover).map(url => ({ url, isCover: false })),
  ];

  return (
    <div className="space-y-3">
      <div
        onDragOver={event => { event.preventDefault(); if (!disabled) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={event => {
          event.preventDefault();
          setDragging(false);
          if (!disabled && event.dataTransfer?.files?.length) upload(event.dataTransfer.files);
        }}
        onClick={() => { if (!disabled) inputRef.current?.click(); }}
        className="flex flex-col items-center justify-center gap-2 py-8 transition-colors"
        style={{
          border: `1px dashed ${dragging ? GOLD : 'rgba(255,255,255,0.16)'}`,
          backgroundColor: dragging ? 'rgba(201,168,76,0.06)' : 'transparent',
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.55 : 1,
        }}
        role="button"
        tabIndex={0}
        onKeyDown={event => { if (event.key === 'Enter' && !disabled) inputRef.current?.click(); }}
      >
        {uploading > 0
          ? <Loader2 size={20} className="animate-spin" style={{ color: GOLD }} />
          : <UploadCloud size={20} style={{ color: disabled ? '#555' : GOLD }} />}
        <p className="text-xs" style={{ color: '#bbb' }}>
          {uploading > 0 ? `Uploading ${uploading} photograph${uploading === 1 ? '' : 's'}…` : disabled ? 'Save the listing first to add photographs' : 'Drop photographs here, or click to choose'}
        </p>
        <p className="text-[10px]" style={{ color: '#666' }}>JPEG, PNG, WebP or AVIF · up to 10MB each · the first becomes the cover</p>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        className="hidden"
        onChange={event => {
          if (event.target.files?.length) upload(event.target.files);
          event.target.value = '';
        }}
      />

      {error && <p role="alert" className="text-[11px]" style={{ color: '#ff9b9b' }}>{error}</p>}

      {images.length === 0 && (
        <p className="text-[11px] flex items-center gap-2" style={{ color: '#555' }}>
          <ImagePlus size={12} /> No photographs yet — listings without one fall back to a placeholder.
        </p>
      )}

      {images.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {images.map(image => (
            <div key={image.url} className="relative group" style={{ border: `1px solid ${image.isCover ? 'rgba(201,168,76,0.45)' : 'rgba(255,255,255,0.08)'}` }}>
              <img src={image.url} alt="" className="w-full object-cover" style={{ aspectRatio: '16 / 9' }} />
              {image.isCover && (
                <span className="absolute top-1.5 left-1.5 text-[9px] px-1.5 py-0.5 tracking-[0.14em] uppercase" style={{ backgroundColor: GOLD, color: '#050505' }}>Cover</span>
              )}
              <div className="flex items-center justify-between gap-1 p-1.5" style={{ backgroundColor: '#0d0d0d' }}>
                <div className="flex items-center gap-1">
                  {!image.isCover && (
                    <button type="button" onClick={() => makeCover(image.url)} title="Use as cover" className="p-1" style={{ color: '#999' }}>
                      <Star size={12} />
                    </button>
                  )}
                  {!image.isCover && (
                    <>
                      <button type="button" onClick={() => move(image.url, -1)} title="Move earlier" className="p-1" style={{ color: '#777' }}><ArrowLeft size={12} /></button>
                      <button type="button" onClick={() => move(image.url, 1)} title="Move later" className="p-1" style={{ color: '#777' }}><ArrowRight size={12} /></button>
                    </>
                  )}
                </div>
                <button type="button" onClick={() => remove(image.url)} title="Remove from listing" className="p-1" style={{ color: '#f87171' }}>
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {!isConfigured() && (
        <p className="text-[10px]" style={{ color: '#777' }}>Storage is not configured, so uploads are unavailable. Paste a URL in the field below instead.</p>
      )}
    </div>
  );
}
