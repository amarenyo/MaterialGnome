function clean(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function artists(value) {
    return [...new Set((Array.isArray(value) ? value : [value]).map(clean).filter(Boolean))].join(', ');
}

export function mediaLabels(title, artist, albumArtist, album) {
    const record = clean(album);
    const performer = artists(artist) || artists(albumArtist);
    const name = clean(title) || record || performer || 'Medien';
    const details = [...new Set([performer, record])].filter(text => text && text !== name);
    return {title: name, subtitle: details.join(' · '), hasAlbum: Boolean(record)};
}
