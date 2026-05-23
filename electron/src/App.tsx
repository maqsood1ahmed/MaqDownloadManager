import React, { useState, useEffect } from 'react';
import { 
  Home, 
  Download, 
  History, 
  Settings, 
  Search, 
  Play, 
  Clock, 
  Monitor,
  DownloadCloud,
  CheckCircle2,
  XCircle,
  Loader2,
  Music,
  Video,
  FolderOpen,
  FolderEdit,
  Trash2,
  ExternalLink,
  PlayCircle,
  RotateCcw,
  AlertTriangle,
  FileX
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

type Tab = 'home' | 'downloads' | 'history' | 'settings';

interface VideoInfo {
  id: string;
  title: string;
  author: string;
  duration: string;
  thumbnailUrl: string;
  qualities: Array<{ tag: string; videoQuality: string; container: string; sizeBytes: number }>;
}

interface DownloadStatus {
  id: string;
  title: string;
  progress: number;
  status: string;
  speed: string;
  eta: string;
  filePath?: string;
  errorMessage?: string;
  originalUrl?: string;
  qualityTag?: string;
  audioOnly?: boolean;
  sizeBytes?: number;
  container?: string;
}

declare global {
  interface Window {
    electron?: {
      invoke: (channel: string, data?: any) => Promise<any>;
    };
  }
}

const API_BASE = `http://${window.location.hostname || 'localhost'}:7287`;

const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<Tab>('home');
  const [url, setUrl] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [videoInfo, setVideoInfo] = useState<VideoInfo | null>(null);
  const [downloads, setDownloads] = useState<DownloadStatus[]>([]);
  const [downloadFolder, setDownloadFolder] = useState<string>(localStorage.getItem('downloadFolder') || '');
  const [preferredQuality, setPreferredQuality] = useState(localStorage.getItem('preferredQuality') || 'max');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [startingDownloads, setStartingDownloads] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState<{ id: string, title: string } | null>(null);
  const [shouldDeleteFile, setShouldDeleteFile] = useState(false);
  const isElectron = !!window.electron;

  const fetchInfo = async () => {
    if (!url) return;
    setIsLoading(true);
    setVideoInfo(null);
    try {
      const response = await fetch(`${API_BASE}/info?url=${encodeURIComponent(url)}`);
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || errorData.message || 'Failed to fetch video info');
      }
      const data = await response.json();
      setVideoInfo(data);
    } catch (error: any) {
      console.error('Error fetching info:', error);
      alert(error.message || 'An error occurred while fetching video info');
    } finally {
      setIsLoading(false);
    }
  };

  const startDownload = async (qualityTag: string, audioOnly: boolean = false, retryUrl?: string) => {
    const finalUrl = retryUrl || url;
    if (!finalUrl) return;

    setStartingDownloads(prev => new Set(prev).add(qualityTag));
    try {
      const response = await fetch(`${API_BASE}/download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          url: finalUrl, 
          qualityTag, 
          audioOnly,
          customPath: downloadFolder 
        })
      });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || 'Download failed to start');
      }
      setActiveTab('downloads');
    } catch (error: any) {
      console.error('Error starting download:', error);
      alert(error.message);
    } finally {
      setStartingDownloads(prev => {
        const next = new Set(prev);
        next.delete(qualityTag);
        return next;
      });
    }
  };

  const retryDownload = async (d: DownloadStatus) => {
    if (d.originalUrl && d.qualityTag) {
      await removeDownload(d.id, false);
      await startDownload(d.qualityTag, d.audioOnly, d.originalUrl);
    }
  };

  const removeDownload = async (id: string, deleteFile: boolean) => {
    try {
      await fetch(`${API_BASE}/remove/${id}?deleteFile=${deleteFile}`, { method: 'POST' });
    } catch (error) {
      console.error('Error removing download:', error);
    } finally {
      setConfirmDelete(null);
      setShouldDeleteFile(false);
    }
  };

  const cancelDownload = async (id: string) => {
    try {
      await fetch(`${API_BASE}/cancel/${id}`, { method: 'POST' });
    } catch (error) {
      console.error('Error cancelling download:', error);
    }
  };

  const openDownloadFolder = () => {
    if (window.electron) {
      window.electron.invoke('open-folder', downloadFolder);
    } else {
      alert('This feature is only available in the Gravity Desktop app.');
    }
  };

  const openFile = (filePath?: string) => {
    if (filePath && window.electron) {
      window.electron.invoke('open-file', filePath);
    } else if (!window.electron) {
      alert('This feature is only available in the Gravity Desktop app.');
    }
  };

  const handleSelectFolder = async () => {
    if (window.electron) {
      const path = await window.electron.invoke('select-folder');
      if (path) {
        setDownloadFolder(path);
        localStorage.setItem('downloadFolder', path);
      }
    } else {
      alert('Folder selection is only available in the Gravity Desktop app.');
    }
  };

  const formatBytes = (bytes?: number) => {
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const response = await fetch(`${API_BASE}/downloads`);
        if (response.ok) {
          const data = await response.json();
          setDownloads(data);
        }
      } catch (error) {
        // Silently fail if backend is down - common during startup
      }
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="app-container">
      {/* Sidebar / Mobile Nav */}
      <aside className="sidebar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ 
            width: '32px', 
            height: '32px', 
            background: 'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary))',
            borderRadius: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
            <DownloadCloud size={18} color="white" />
          </div>
          <h2 style={{ fontSize: '18px', fontWeight: 800, letterSpacing: '-0.5px' }}>GRAVITY</h2>
        </div>

        <nav style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <NavItem icon={<Home size={20} />} label="Home" active={activeTab === 'home'} onClick={() => setActiveTab('home')} />
          <NavItem icon={<Download size={20} />} label="Downloads" active={activeTab === 'downloads'} onClick={() => setActiveTab('downloads')} />
          <NavItem icon={<History size={20} />} label="History" active={activeTab === 'history'} onClick={() => setActiveTab('history')} />
          <NavItem icon={<Settings size={20} />} label="Settings" active={activeTab === 'settings'} onClick={() => setActiveTab('settings')} />
        </nav>

        {!isElectron && (
          <div className="glass-card" style={{ marginTop: 'auto', padding: '12px', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#ef4444', marginBottom: '4px' }}>
              <AlertTriangle size={16} />
              <span style={{ fontSize: '12px', fontWeight: 700 }}>Browser Mode</span>
            </div>
            <p style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Folder selection and file playback are disabled. Please use the Desktop app.</p>
          </div>
        )}
      </aside>

      {/* Main Content */}
      <main className="main-content">
        <AnimatePresence mode="wait">
          {activeTab === 'home' && (
            <motion.div 
              key="home"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <h1 style={{ fontSize: '32px', marginBottom: '8px' }}>Downloader</h1>
              <p style={{ color: 'var(--text-muted)', marginBottom: '32px' }}>Paste a video URL to start downloading in high quality.</p>

                <div className="glass-card" style={{ padding: '8px', display: 'flex', gap: '12px', marginBottom: '40px', alignItems: 'center' }}>
                  <div style={{ flex: 1, position: 'relative' }}>
                    <Search size={20} style={{ position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                    <input 
                      type="text" 
                      placeholder="Paste YouTube, Shorts, or Playlist URL..."
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      style={{ 
                        width: '100%', 
                        background: 'transparent', 
                        border: 'none', 
                        padding: '14px 16px 14px 48px',
                        color: 'white',
                        fontSize: '16px',
                        outline: 'none'
                      }}
                    />
                  </div>
                  
                  <button className="btn-primary" onClick={fetchInfo} disabled={isLoading} style={{ height: '48px', padding: '0 24px' }}>
                    {isLoading ? <Loader2 size={20} className="animate-spin" /> : <Play size={20} />}
                    Analyze
                  </button>
                </div>

              {videoInfo && (
                <div className="glass-card animate-fade-in" style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: '24px', padding: '24px' }}>
                  <img 
                    src={videoInfo.thumbnailUrl} 
                    alt="Thumbnail" 
                    style={{ width: '100%', borderRadius: '12px', aspectRatio: '16/9', objectFit: 'cover' }}
                  />
                  <div>
                    <h3 style={{ fontSize: '24px', marginBottom: '8px' }}>{videoInfo.title}</h3>
                    <p style={{ color: 'var(--text-muted)', marginBottom: '24px' }}>{videoInfo.author} • {videoInfo.duration}</p>
                    
                    <h4 style={{ fontSize: '14px', color: 'var(--text-muted)', marginBottom: '12px', textTransform: 'uppercase', letterSpacing: '1px' }}>Video Qualities</h4>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '12px', marginBottom: '24px' }}>
                      {videoInfo.qualities?.map((q, index) => (
                        <div 
                          key={q.tag} 
                          className={`glass-card quality-card ${
                            selectedTag === q.tag ? 'selected' : 
                            (preferredQuality === 'max' && index === 0 && !selectedTag) ? 'recommended' : 
                            (q.videoQuality.includes(preferredQuality) && !selectedTag) ? 'recommended' : ''
                          }`}
                          onClick={() => setSelectedTag(q.tag)}
                          style={{ cursor: 'pointer' }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center', marginBottom: '4px' }}>
                            <Video size={16} color="var(--text-muted)" />
                            <button 
                              className="action-icon-btn" 
                              onClick={() => startDownload(q.tag)}
                              disabled={startingDownloads.has(q.tag)}
                              title="Download this quality"
                            >
                              {startingDownloads.has(q.tag) ? (
                                <Loader2 size={16} className="animate-spin" />
                              ) : (
                                <Download size={16} />
                              )}
                            </button>
                          </div>
                          <div style={{ fontWeight: 700, fontSize: '14px' }}>{q.videoQuality}</div>
                          <div style={{ fontSize: '10px', opacity: 0.7 }}>{q.container.toUpperCase()} • {(q.sizeBytes / 1024 / 1024).toFixed(1)} MB</div>
                          {/* Removed preferred badge */}
                        </div>
                      ))}
                    </div>

                    <h4 style={{ fontSize: '14px', color: 'var(--text-muted)', marginBottom: '12px', textTransform: 'uppercase', letterSpacing: '1px' }}>Audio Only</h4>
                    <div 
                      className={`glass-card quality-card ${
                        selectedTag === 'audio' ? 'selected' : 
                        (preferredQuality === 'audio' && !selectedTag) ? 'recommended' : ''
                      }`}
                      style={{ width: '140px', cursor: 'pointer' }}
                      onClick={() => setSelectedTag('audio')}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center', marginBottom: '4px' }}>
                        <Music size={16} color="var(--text-muted)" />
                        <button 
                          className="action-icon-btn" 
                          onClick={() => startDownload('audio', true)}
                          disabled={startingDownloads.has('audio')}
                          title="Download Audio"
                        >
                          {startingDownloads.has('audio') ? (
                            <Loader2 size={16} className="animate-spin" />
                          ) : (
                            <Download size={16} />
                          )}
                        </button>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: '14px' }}>High Quality</div>
                      <div style={{ fontSize: '10px', opacity: 0.7 }}>MP3 / M4A</div>
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {activeTab === 'downloads' && (
            <motion.div 
              key="downloads"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '32px' }}>
                <h1 style={{ fontSize: '32px' }}>Downloads</h1>
                <button 
                  className="btn-primary" 
                  style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}
                  onClick={openDownloadFolder}
                >
                  <FolderOpen size={18} />
                  Open Folder
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {downloads.length === 0 ? (
                  <p style={{ color: 'var(--text-muted)' }}>No active downloads.</p>
                ) : (
                  downloads.map(d => (
                    <div key={d.id} className="glass-card" style={{ padding: '20px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px', alignItems: 'flex-start' }}>
                        <div style={{ flex: 1, marginRight: '20px' }}>
                          <h4 style={{ fontWeight: 600, marginBottom: '4px' }}>{d.title}</h4>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-muted)' }}>
                            <span style={{ 
                              background: 'rgba(255,255,255,0.1)', 
                              padding: '2px 6px', 
                              borderRadius: '4px',
                              textTransform: 'uppercase',
                              fontWeight: 700,
                              fontSize: '10px'
                            }}>
                              {d.container}
                            </span>
                            <span>•</span>
                            <span>{formatBytes(d.sizeBytes)}</span>
                            <span>•</span>
                            <span>{d.status} • {d.speed} • {d.eta}</span>
                          </div>
                          {d.errorMessage && (
                            <div style={{ fontSize: '12px', color: '#ef4444', marginTop: '4px' }}>
                              Error: {d.errorMessage}
                            </div>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                          {d.status === 'Completed' && (
                            <>
                              <button 
                                className="icon-btn" 
                                onClick={() => openFile(d.filePath)}
                                title="Open File"
                              >
                                <PlayCircle size={22} color="var(--accent-primary)" />
                              </button>
                              <button 
                                className="icon-btn" 
                                onClick={() => setConfirmDelete({ id: d.id, title: d.title })}
                                title="Remove from list"
                              >
                                <Trash2 size={18} color="#94a3b8" />
                              </button>
                            </>
                          )}
                          {(d.status === 'Cancelled' || d.status === 'Failed') && (
                            <>
                              <button 
                                className="icon-btn" 
                                onClick={() => retryDownload(d)}
                                title="Retry download"
                              >
                                <RotateCcw size={18} color="var(--accent-primary)" />
                              </button>
                              <button 
                                className="icon-btn" 
                                onClick={() => setConfirmDelete({ id: d.id, title: d.title })}
                                title="Remove from list"
                              >
                                <Trash2 size={18} color="#94a3b8" />
                              </button>
                            </>
                          )}
                          {(d.status === 'Downloading' || d.status === 'Pending') && (
                            <button 
                              className="icon-btn" 
                              onClick={() => cancelDownload(d.id)}
                              title="Cancel download"
                            >
                              <XCircle size={18} color="#ef4444" />
                            </button>
                          )}
                          {d.status === 'Completed' ? <CheckCircle2 color="#22c55e" size={20} /> : d.status === 'Failed' ? <XCircle color="#ef4444" size={20} /> : d.status === 'Cancelled' ? <XCircle color="#94a3b8" size={20} /> : null}
                        </div>
                      </div>
                      <div style={{ height: '6px', background: 'rgba(255,255,255,0.05)', borderRadius: '3px', overflow: 'hidden' }}>
                        <motion.div 
                          initial={{ width: 0 }}
                          animate={{ width: `${d.progress}%` }}
                          style={{ height: '100%', background: 'linear-gradient(90deg, var(--accent-primary), var(--accent-secondary))' }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          )}

          {activeTab === 'settings' && (
            <motion.div 
              key="settings"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <h1 style={{ fontSize: '32px', marginBottom: '32px' }}>Settings</h1>
              
              <div className="glass-card" style={{ padding: '24px', marginBottom: '24px' }}>
                <h3 style={{ marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FolderOpen size={20} color="var(--accent-primary)" />
                  Download Directory
                </h3>
                <p style={{ color: 'var(--text-muted)', marginBottom: '20px', fontSize: '14px' }}>
                  Choose where your downloaded videos and audio files will be saved.
                </p>
                
                <div style={{ display: 'flex', gap: '12px' }}>
                  <div className="glass-card" style={{ flex: 1, padding: '12px 16px', background: 'rgba(0,0,0,0.2)', color: 'var(--text-muted)', fontSize: '14px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {downloadFolder || 'Default (Downloads/GravityDownloads)'}
                  </div>
                  <button className="btn-primary" onClick={handleSelectFolder}>
                    <FolderEdit size={18} />
                    Change
                  </button>
                </div>
              </div>

            </motion.div>
          )}
        </AnimatePresence>

        {/* Confirmation Modal */}
        <AnimatePresence>
          {confirmDelete && (
            <div className="modal-overlay">
              <motion.div 
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="glass-card modal-content"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px', color: '#ef4444' }}>
                  <AlertTriangle size={24} />
                  <h3 style={{ fontSize: '20px' }}>Remove Download?</h3>
                </div>
                
                <p style={{ color: 'var(--text-muted)', marginBottom: '24px', lineHeight: '1.6' }}>
                  Are you sure you want to remove <span style={{ color: 'white', fontWeight: 600 }}>"{confirmDelete.title}"</span> from the list?
                </p>

                <label style={{ 
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: '10px', 
                  marginBottom: '32px', 
                  cursor: 'pointer',
                  padding: '12px',
                  background: 'rgba(255,255,255,0.05)',
                  borderRadius: '8px',
                  border: shouldDeleteFile ? '1px solid #ef4444' : '1px solid transparent',
                  transition: 'all 0.2s'
                }}>
                  <input 
                    type="checkbox" 
                    checked={shouldDeleteFile}
                    onChange={(e) => setShouldDeleteFile(e.target.checked)}
                    style={{ width: '18px', height: '18px', accentColor: '#ef4444' }}
                  />
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <FileX size={16} color={shouldDeleteFile ? '#ef4444' : 'var(--text-muted)'} />
                    <span style={{ fontSize: '14px', color: shouldDeleteFile ? 'white' : 'var(--text-muted)' }}>
                      Also delete the file from my computer
                    </span>
                  </div>
                </label>

                <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
                  <button className="btn-secondary" onClick={() => setConfirmDelete(null)}>Cancel</button>
                  <button 
                    className="btn-primary" 
                    style={{ background: shouldDeleteFile ? '#ef4444' : 'var(--accent-primary)' }}
                    onClick={() => removeDownload(confirmDelete.id, shouldDeleteFile)}
                  >
                    {shouldDeleteFile ? 'Delete Permanently' : 'Remove from List'}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </main>

      <style>{`
        .animate-spin { animation: spin 1s linear infinite; }
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        
        .quality-card {
          padding: 12px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
          border: 1px solid var(--glass-border);
          background: transparent;
          color: white;
          width: 100%;
          transition: all 0.2s ease;
          position: relative;
        }

        .quality-card:hover {
          background: rgba(255, 255, 255, 0.05);
          border-color: rgba(255, 255, 255, 0.2);
        }

        .quality-card.recommended {
          border-color: rgba(56, 189, 248, 0.3);
          background: rgba(56, 189, 248, 0.03);
        }

        .quality-card.selected {
          border-color: var(--accent-primary);
          background: rgba(56, 189, 248, 0.1);
          box-shadow: 0 0 15px rgba(56, 189, 248, 0.2);
        }

        .icon-btn {
          background: transparent;
          border: none;
          cursor: pointer;
          padding: 4px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 6px;
          transition: background 0.2s;
        }

        .icon-btn:hover {
          background: rgba(255, 255, 255, 0.05);
        }

        .modal-overlay {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background: rgba(0, 0, 0, 0.7);
          backdrop-filter: blur(8px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
        }

        .modal-content {
          width: 450px;
          padding: 32px;
          background: #1e293b;
          border: 1px solid var(--glass-border);
        }

        .btn-secondary {
          background: transparent;
          border: 1px solid var(--glass-border);
          color: white;
          padding: 10px 20px;
          border-radius: 8px;
          cursor: pointer;
          font-weight: 600;
          transition: all 0.2s;
        }

        .btn-secondary:hover {
          background: rgba(255, 255, 255, 0.05);
        }

        .quality-select {
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid var(--glass-border);
          color: white;
          padding: 8px 12px;
          border-radius: 8px;
          outline: none;
          cursor: pointer;
          font-family: inherit;
          font-size: 14px;
          transition: all 0.2s;
        }

        .quality-select:hover {
          background: rgba(255, 255, 255, 0.08);
          border-color: var(--accent-primary);
        }

        .quality-select option {
          background: #1e293b;
          color: white;
        }

        .action-icon-btn {
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid var(--glass-border);
          border-radius: 8px;
          color: white;
          width: 32px;
          height: 32px;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: all 0.2s;
        }

        .action-icon-btn:hover {
          background: var(--accent-primary);
          border-color: var(--accent-primary);
          transform: scale(1.1);
        }

        .action-icon-btn:active {
          transform: scale(0.95);
        }

        .badge {
          position: absolute;
          top: -8px;
          right: -8px;
          background: var(--accent-primary);
          color: white;
          font-size: 10px;
          font-weight: 800;
          padding: 2px 6px;
          border-radius: 4px;
          text-transform: uppercase;
          box-shadow: 0 2px 4px rgba(0,0,0,0.2);
        }

      `}</style>
    </div>
  );
};

const NavItem: React.FC<{ icon: React.ReactNode, label: string, active: boolean, onClick: () => void }> = ({ icon, label, active, onClick }) => (
  <div className={`nav-item ${active ? 'active' : ''}`} onClick={onClick}>
    {icon}
    <span style={{ fontWeight: active ? 600 : 400 }}>{label}</span>
  </div>
);

export default App;
