import React, { useState, useEffect, useRef } from 'react';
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
  FileX,
  Plus,
  Info,
  Sliders,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  FileArchive,
  Image,
  Cpu,
  File,
  X,
  Gauge,
  Activity,
  ArrowUpDown
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

type Tab = 'all' | 'downloading' | 'completed' | 'failed' | 'video' | 'audio' | 'compressed' | 'documents' | 'programs' | 'images' | 'other' | 'settings';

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

// Helper to determine category from file extension or container name
const getFileCategory = (container?: string, title?: string) => {
  const ext = (container || title?.split('.').pop() || '').toLowerCase();
  if (['mp4', 'mkv', 'webm', 'avi', 'mov', 'flv', '3gp'].includes(ext)) return 'video';
  if (['mp3', 'm4a', 'wav', 'aac', 'flac', 'ogg', 'wma'].includes(ext)) return 'audio';
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', '7zip'].includes(ext)) return 'compressed';
  if (['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'rtf', 'csv'].includes(ext)) return 'documents';
  if (['exe', 'dmg', 'pkg', 'msi', 'deb', 'app', 'sh', 'bat'].includes(ext)) return 'programs';
  if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'ico'].includes(ext)) return 'images';
  return 'other';
};

const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<Tab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'date' | 'name' | 'size' | 'speed'>('date');
  const [downloads, setDownloads] = useState<DownloadStatus[]>([]);
  const [downloadFolder, setDownloadFolder] = useState<string>(localStorage.getItem('downloadFolder') || '');
  const [confirmDelete, setConfirmDelete] = useState<{ id: string, title: string } | null>(null);
  const [shouldDeleteFile, setShouldDeleteFile] = useState(false);
  const [speedLimit, setSpeedLimit] = useState<number>(0); // 0 = No limit
  
  // Link analyzer modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzedInfo, setAnalyzedInfo] = useState<VideoInfo | null>(null);
  const [customName, setCustomName] = useState('');
  const [selectedQuality, setSelectedQuality] = useState<string>('direct');
  const [isAudioOnly, setIsAudioOnly] = useState(false);
  
  // Selection / Detail Drawer state
  const [selectedDownloadId, setSelectedDownloadId] = useState<string | null>(null);

  // Speed History for SVG Graph
  const [speedHistory, setSpeedHistory] = useState<number[]>(new Array(20).fill(0));

  const isElectron = !!window.electron;

  // Poll downloads
  useEffect(() => {
    const fetchDownloads = async () => {
      try {
        const response = await fetch(`${API_BASE}/downloads`);
        if (response.ok) {
          const data = await response.json();
          setDownloads(data);

          // Calculate total speed of active downloads
          let totalSpeedBytes = 0;
          data.forEach((d: DownloadStatus) => {
            if (d.status === 'Downloading') {
              const speedMatch = d.speed.match(/([\d.]+)\s*(KB|MB|B)\/s/);
              if (speedMatch) {
                const val = parseFloat(speedMatch[1]);
                const unit = speedMatch[2];
                if (unit === 'MB') totalSpeedBytes += val * 1024 * 1024;
                else if (unit === 'KB') totalSpeedBytes += val * 1024;
                else totalSpeedBytes += val;
              }
            }
          });

          // Add to speed history
          setSpeedHistory(prev => {
            const next = [...prev.slice(1), totalSpeedBytes];
            return next;
          });
        }
      } catch (error) {
        // Silent catch during startup
      }
    };

    const interval = setInterval(fetchDownloads, 1000);
    return () => clearInterval(interval);
  }, []);

  // Fetch speed limit on load
  useEffect(() => {
    const fetchLimit = async () => {
      try {
        const response = await fetch(`${API_BASE}/speed-limit`);
        if (response.ok) {
          const data = await response.json();
          setSpeedLimit(data.limit);
        }
      } catch (error) {
        console.error('Error fetching speed limit:', error);
      }
    };
    fetchLimit();
  }, []);

  // Update speed limit
  const updateSpeedLimit = async (limitBytes: number) => {
    try {
      const response = await fetch(`${API_BASE}/speed-limit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: limitBytes })
      });
      if (response.ok) {
        setSpeedLimit(limitBytes);
      }
    } catch (error) {
      console.error('Error updating speed limit:', error);
    }
  };

  // Analyze URL in Modal
  const handleAnalyze = async () => {
    if (!urlInput) return;
    setIsAnalyzing(true);
    setAnalyzedInfo(null);
    setCustomName('');
    try {
      const response = await fetch(`${API_BASE}/info?url=${encodeURIComponent(urlInput)}`);
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || errorData.message || 'Failed to fetch details');
      }
      const data = (await response.json()) as VideoInfo;
      setAnalyzedInfo(data);
      setCustomName(data.title);
      // Select the first quality tag by default
      if (data.qualities && data.qualities.length > 0) {
        setSelectedQuality(data.qualities[0].tag);
      } else {
        setSelectedQuality('direct');
      }
    } catch (error: any) {
      console.error('Error analyzing URL:', error);
      alert(error.message || 'An error occurred while analyzing the URL');
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Submit Download
  const handleStartDownload = async () => {
    if (!urlInput) return;

    try {
      const response = await fetch(`${API_BASE}/download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          url: urlInput, 
          qualityTag: selectedQuality, 
          audioOnly: isAudioOnly || selectedQuality === 'audio',
          customPath: downloadFolder,
          customFileName: customName 
        })
      });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || 'Download failed to start');
      }
      setIsAddModalOpen(false);
      setUrlInput('');
      setAnalyzedInfo(null);
      setCustomName('');
      setActiveTab('all');
    } catch (error: any) {
      console.error('Error starting download:', error);
      alert(error.message);
    }
  };

  const removeDownload = async (id: string, deleteFile: boolean) => {
    try {
      await fetch(`${API_BASE}/remove/${id}?deleteFile=${deleteFile}`, { method: 'POST' });
      if (selectedDownloadId === id) setSelectedDownloadId(null);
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

  const retryDownload = async (d: DownloadStatus) => {
    if (d.originalUrl && d.qualityTag) {
      try {
        await fetch(`${API_BASE}/remove/${d.id}?deleteFile=false`, { method: 'POST' });
        await fetch(`${API_BASE}/download`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            url: d.originalUrl, 
            qualityTag: d.qualityTag, 
            audioOnly: d.audioOnly,
            customPath: downloadFolder,
            customFileName: d.title
          })
        });
      } catch (error) {
        console.error('Error retrying download:', error);
      }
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

  // Filtering Logic
  const filteredDownloads = downloads.filter(d => {
    // 1. Search Query
    if (searchQuery && !d.title.toLowerCase().includes(searchQuery.toLowerCase()) && !d.originalUrl?.toLowerCase().includes(searchQuery.toLowerCase())) {
      return false;
    }
    
    // 2. Tab Filter
    if (activeTab === 'all') return true;
    if (activeTab === 'downloading') return d.status === 'Downloading' || d.status === 'Pending';
    if (activeTab === 'completed') return d.status === 'Completed';
    if (activeTab === 'failed') return d.status === 'Failed' || d.status === 'Cancelled';
    
    // Category based filtering
    const cat = getFileCategory(d.container, d.title);
    return activeTab === cat;
  });

  // Sorting Logic
  const sortedDownloads = [...filteredDownloads].sort((a, b) => {
    if (sortBy === 'name') return a.title.localeCompare(b.title);
    if (sortBy === 'size') return (b.sizeBytes || 0) - (a.sizeBytes || 0);
    
    // Speed sorting
    if (sortBy === 'speed') {
      const getSpeedVal = (s: string) => {
        const m = s.match(/([\d.]+)\s*(KB|MB|B)/);
        if (!m) return 0;
        const val = parseFloat(m[1]);
        if (m[2] === 'MB') return val * 1024 * 1024;
        if (m[2] === 'KB') return val * 1024;
        return val;
      };
      return getSpeedVal(b.speed) - getSpeedVal(a.speed);
    }
    
    // Default: Sort by date (we don't store explicitly, but order in Dict/Array is insertion order, so newer at the bottom or top?
    // Let's assume insertion order is preserved, so newer elements are appended at the end. We'll show newer first.
    return 0; // maintain polling sequence
  });

  // Category counts
  const getCounts = (tab: Tab) => {
    return downloads.filter(d => {
      if (tab === 'all') return true;
      if (tab === 'downloading') return d.status === 'Downloading' || d.status === 'Pending';
      if (tab === 'completed') return d.status === 'Completed';
      if (tab === 'failed') return d.status === 'Failed' || d.status === 'Cancelled';
      
      const cat = getFileCategory(d.container, d.title);
      return tab === cat;
    }).length;
  };

  const getFileCategoryIcon = (cat: string) => {
    switch (cat) {
      case 'video': return <Video size={18} style={{ color: '#38bdf8' }} />;
      case 'audio': return <Music size={18} style={{ color: '#34d399' }} />;
      case 'compressed': return <FileArchive size={18} style={{ color: '#fbbf24' }} />;
      case 'documents': return <FileText size={18} style={{ color: '#f87171' }} />;
      case 'programs': return <Cpu size={18} style={{ color: '#c084fc' }} />;
      case 'images': return <Image size={18} style={{ color: '#f472b6' }} />;
      default: return <File size={18} style={{ color: '#94a3b8' }} />;
    }
  };

  // Selected download details
  const selectedDownload = downloads.find(d => d.id === selectedDownloadId);

  // Aggregated current download speed formatted
  const getAggregateSpeedString = () => {
    const currentSpeed = speedHistory[speedHistory.length - 1] || 0;
    if (currentSpeed === 0) return '0 B/s';
    if (currentSpeed < 1024) return `${currentSpeed.toFixed(0)} B/s`;
    if (currentSpeed < 1024 * 1024) return `${(currentSpeed / 1024).toFixed(1)} KB/s`;
    return `${(currentSpeed / (1024 * 1024)).toFixed(1)} MB/s`;
  };

  // SVG speed line generator
  const maxSpeed = Math.max(...speedHistory, 1024 * 1024); // at least 1MB/s scale
  const points = speedHistory.map((speed, i) => {
    const x = (i / 19) * 180;
    const y = 40 - (speed / maxSpeed) * 35;
    return `${x},${y}`;
  }).join(' ');

  return (
    <div className="app-container">
      {/* Sidebar Navigation */}
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-logo">
            <DownloadCloud size={18} color="white" />
          </div>
          <h2>GRAVITY</h2>
        </div>

        <button className="btn-primary add-url-btn" onClick={() => setIsAddModalOpen(true)}>
          <Plus size={18} />
          Add URL
        </button>

        <div className="nav-section">
          <span className="section-title">TASKS</span>
          <nav className="nav-list">
            <NavItem 
              icon={<Home size={18} />} 
              label="All Downloads" 
              active={activeTab === 'all'} 
              count={getCounts('all')} 
              onClick={() => setActiveTab('all')} 
            />
            <NavItem 
              icon={<Gauge size={18} />} 
              label="Downloading" 
              active={activeTab === 'downloading'} 
              count={getCounts('downloading')} 
              onClick={() => setActiveTab('downloading')} 
            />
            <NavItem 
              icon={<CheckCircle2 size={18} />} 
              label="Completed" 
              active={activeTab === 'completed'} 
              count={getCounts('completed')} 
              onClick={() => setActiveTab('completed')} 
            />
            <NavItem 
              icon={<XCircle size={18} />} 
              label="Failed / Stopped" 
              active={activeTab === 'failed'} 
              count={getCounts('failed')} 
              onClick={() => setActiveTab('failed')} 
            />
          </nav>
        </div>

        <div className="nav-section">
          <span className="section-title">CATEGORIES</span>
          <nav className="nav-list">
            <NavItem 
              icon={<Video size={18} />} 
              label="Videos" 
              active={activeTab === 'video'} 
              count={getCounts('video')} 
              onClick={() => setActiveTab('video')} 
            />
            <NavItem 
              icon={<Music size={18} />} 
              label="Audio" 
              active={activeTab === 'audio'} 
              count={getCounts('audio')} 
              onClick={() => setActiveTab('audio')} 
            />
            <NavItem 
              icon={<FileArchive size={18} />} 
              label="Compressed" 
              active={activeTab === 'compressed'} 
              count={getCounts('compressed')} 
              onClick={() => setActiveTab('compressed')} 
            />
            <NavItem 
              icon={<FileText size={18} />} 
              label="Documents" 
              active={activeTab === 'documents'} 
              count={getCounts('documents')} 
              onClick={() => setActiveTab('documents')} 
            />
            <NavItem 
              icon={<Cpu size={18} />} 
              label="Programs" 
              active={activeTab === 'programs'} 
              count={getCounts('programs')} 
              onClick={() => setActiveTab('programs')} 
            />
            <NavItem 
              icon={<Image size={18} />} 
              label="Images" 
              active={activeTab === 'images'} 
              count={getCounts('images')} 
              onClick={() => setActiveTab('images')} 
            />
            <NavItem 
              icon={<File size={18} />} 
              label="Other files" 
              active={activeTab === 'other'} 
              count={getCounts('other')} 
              onClick={() => setActiveTab('other')} 
            />
          </nav>
        </div>

        <div className="nav-section mt-auto">
          <span className="section-title">SETTINGS</span>
          <nav className="nav-list">
            <NavItem 
              icon={<Settings size={18} />} 
              label="Preferences" 
              active={activeTab === 'settings'} 
              onClick={() => setActiveTab('settings')} 
            />
          </nav>
        </div>

        {/* Real-time Bandwidth Graph & Throttler */}
        <div className="speed-graph-card glass-card">
          <div className="graph-header">
            <span className="graph-title">
              <Activity size={14} color="var(--accent-primary)" />
              Speed Monitor
            </span>
            <span className="graph-value">{getAggregateSpeedString()}</span>
          </div>
          <div className="svg-container">
            <svg width="100%" height="40" viewBox="0 0 180 40" preserveAspectRatio="none">
              <defs>
                <linearGradient id="speedGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(56, 189, 248, 0.4)"/>
                  <stop offset="100%" stopColor="rgba(56, 189, 248, 0)"/>
                </linearGradient>
              </defs>
              <polyline
                fill="none"
                stroke="var(--accent-primary)"
                strokeWidth="1.5"
                points={points}
              />
              <polygon
                fill="url(#speedGrad)"
                points={`0,40 ${points} 180,40`}
              />
            </svg>
          </div>
          <div className="throttler-header">
            <Sliders size={12} color="var(--text-muted)" />
            <span>Speed Limiter</span>
          </div>
          <div className="throttler-segments">
            <button className={speedLimit === 0 ? 'active' : ''} onClick={() => updateSpeedLimit(0)}>Unlimited</button>
            <button className={speedLimit === 512000 ? 'active' : ''} onClick={() => updateSpeedLimit(512000)}>500K</button>
            <button className={speedLimit === 1048576 ? 'active' : ''} onClick={() => updateSpeedLimit(1048576)}>1M</button>
            <button className={speedLimit === 5242880 ? 'active' : ''} onClick={() => updateSpeedLimit(5242880)}>5M</button>
          </div>
        </div>
      </aside>

      {/* Main Content Pane */}
      <main className="main-content flex-row">
        <div className="downloads-pane">
          {activeTab !== 'settings' ? (
            <div className="pane-wrapper">
              <div className="pane-header">
                <div>
                  <h1>{activeTab.charAt(0).toUpperCase() + activeTab.slice(1)} Downloads</h1>
                  <p className="subtitle">Manage, pause, resume, and categorize your local files.</p>
                </div>
                <button 
                  className="btn-primary outline-btn"
                  onClick={openDownloadFolder}
                >
                  <FolderOpen size={16} />
                  Open Folder
                </button>
              </div>

              {/* Filtering Toolbar */}
              <div className="toolbar glass-card">
                <div className="search-box">
                  <Search size={18} color="var(--text-muted)" />
                  <input 
                    type="text" 
                    placeholder="Search by file name, extension, or source..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  {searchQuery && (
                    <button className="clear-btn" onClick={() => setSearchQuery('')}>
                      <X size={16} />
                    </button>
                  )}
                </div>

                <div className="toolbar-actions">
                  <div className="sort-select">
                    <ArrowUpDown size={14} color="var(--text-muted)" />
                    <select value={sortBy} onChange={(e: any) => setSortBy(e.target.value)}>
                      <option value="date">Date Added</option>
                      <option value="name">File Name</option>
                      <option value="size">File Size</option>
                      <option value="speed">Download Speed</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Downloads List */}
              <div className="downloads-list">
                {sortedDownloads.length === 0 ? (
                  <div className="empty-state glass-card">
                    <DownloadCloud size={48} className="empty-icon animate-pulse" />
                    <h3>No downloads found</h3>
                    <p>Click "Add URL" to start importing direct files, videos, or audio streams.</p>
                  </div>
                ) : (
                  sortedDownloads.map(d => {
                    const cat = getFileCategory(d.container, d.title);
                    const isSelected = selectedDownloadId === d.id;
                    return (
                      <div 
                        key={d.id} 
                        className={`download-item glass-card ${isSelected ? 'selected' : ''}`}
                        onClick={() => setSelectedDownloadId(d.id)}
                      >
                        <div className="item-main">
                          <div className="item-icon-box">
                            {getFileCategoryIcon(cat)}
                          </div>
                          
                          <div className="item-details">
                            <div className="item-title-row">
                              <span className="item-title" title={d.title}>{d.title}</span>
                              <span className="item-ext-badge">{d.container?.toUpperCase() || 'BIN'}</span>
                            </div>

                            <div className="item-info-row">
                              <span className="status-label" data-status={d.status}>
                                {d.status}
                              </span>
                              {d.status === 'Downloading' && (
                                <>
                                  <span className="separator">•</span>
                                  <span>{formatBytes(Math.round((d.progress / 100) * (d.sizeBytes || 0)))} of {formatBytes(d.sizeBytes)}</span>
                                  <span className="separator">•</span>
                                  <span className="speed">{d.speed}</span>
                                  <span className="separator">•</span>
                                  <span className="eta">{d.eta}</span>
                                </>
                              )}
                              {d.status === 'Completed' && (
                                <>
                                  <span className="separator">•</span>
                                  <span>{formatBytes(d.sizeBytes)}</span>
                                  <span className="separator">•</span>
                                  <span className="completed-date">Saved to local disk</span>
                                </>
                              )}
                              {(d.status === 'Failed' || d.status === 'Cancelled') && (
                                <>
                                  <span className="separator">•</span>
                                  <span>{formatBytes(d.sizeBytes)}</span>
                                  {d.errorMessage && (
                                    <>
                                      <span className="separator">•</span>
                                      <span className="error-text" title={d.errorMessage}>{d.errorMessage}</span>
                                    </>
                                  )}
                                </>
                              )}
                            </div>
                          </div>

                          <div className="item-actions" onClick={e => e.stopPropagation()}>
                            {d.status === 'Completed' && (
                              <>
                                <button className="circle-btn" onClick={() => openFile(d.filePath)} title="Open File">
                                  <PlayCircle size={18} />
                                </button>
                                <button className="circle-btn" onClick={() => setConfirmDelete({ id: d.id, title: d.title })} title="Remove">
                                  <Trash2 size={16} />
                                </button>
                              </>
                            )}
                            {(d.status === 'Cancelled' || d.status === 'Failed') && (
                              <>
                                <button className="circle-btn accent" onClick={() => retryDownload(d)} title="Restart Download">
                                  <RotateCcw size={16} />
                                </button>
                                <button className="circle-btn" onClick={() => setConfirmDelete({ id: d.id, title: d.title })} title="Remove">
                                  <Trash2 size={16} />
                                </button>
                              </>
                            )}
                            {(d.status === 'Downloading' || d.status === 'Pending') && (
                              <button className="circle-btn cancel" onClick={() => cancelDownload(d.id)} title="Stop Download">
                                <XCircle size={18} />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Connection segment Progress bar */}
                        <div className="progress-container">
                          <div className="progress-bg">
                            <motion.div 
                              className={`progress-fill ${d.status === 'Downloading' ? 'animating' : ''}`}
                              initial={{ width: 0 }}
                              animate={{ width: `${d.progress}%` }}
                              transition={{ duration: 0.3 }}
                              style={{ 
                                background: d.status === 'Failed' 
                                  ? '#ef4444' 
                                  : d.status === 'Cancelled' 
                                  ? '#64748b' 
                                  : 'linear-gradient(90deg, var(--accent-primary), var(--accent-secondary))' 
                              }}
                            />
                          </div>
                          <span className="progress-percent">{d.progress}%</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            /* Settings Panel */
            <div className="settings-panel">
              <h1>Preferences</h1>
              <p className="subtitle">Configure folder directories, networks, and advanced flags.</p>

              <div className="glass-card settings-section">
                <h3 className="section-subtitle">
                  <FolderOpen size={18} color="var(--accent-primary)" />
                  Default Save Path
                </h3>
                <p>Choose where all direct, video, and audio downloads will be placed on your machine.</p>
                <div className="folder-picker mt-12">
                  <div className="folder-display">
                    {downloadFolder || 'Default (Downloads/GravityDownloads)'}
                  </div>
                  <button className="btn-primary" onClick={handleSelectFolder}>
                    <FolderEdit size={16} />
                    Browse
                  </button>
                </div>
              </div>

              <div className="glass-card settings-section">
                <h3 className="section-subtitle">
                  <Info size={18} color="var(--accent-primary)" />
                  Application Diagnostics
                </h3>
                <div className="diagnostics-grid">
                  <div className="diagnostic-item">
                    <span className="label">Framework Mode:</span>
                    <span className="val">{isElectron ? 'Desktop (Electron)' : 'Web Browser'}</span>
                  </div>
                  <div className="diagnostic-item">
                    <span className="label">Local Server Host:</span>
                    <span className="val">{API_BASE}</span>
                  </div>
                  <div className="diagnostic-item">
                    <span className="label">Available Backends:</span>
                    <span className="val">YoutubeExplode / TikWM Media / Direct HttpClient</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Side Details Inspector Panel */}
        <AnimatePresence>
          {selectedDownload && activeTab !== 'settings' && (
            <motion.div 
              className="inspector-panel glass-card"
              initial={{ opacity: 0, x: 100 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 100 }}
            >
              <div className="inspector-header">
                <h3>Details</h3>
                <button className="close-btn" onClick={() => setSelectedDownloadId(null)}>
                  <X size={16} />
                </button>
              </div>

              <div className="inspector-content">
                <div className="meta-block">
                  <div className="inspector-file-icon">
                    {getFileCategoryIcon(getFileCategory(selectedDownload.container, selectedDownload.title))}
                  </div>
                  <span className="inspector-filename" title={selectedDownload.title}>
                    {selectedDownload.title}
                  </span>
                  <span className="inspector-status" data-status={selectedDownload.status}>
                    {selectedDownload.status}
                  </span>
                </div>

                <div className="divider" />

                <div className="meta-list">
                  <div className="meta-item">
                    <span className="label">File Extension</span>
                    <span className="value">.{selectedDownload.container || 'unknown'}</span>
                  </div>
                  <div className="meta-item">
                    <span className="label">File Size</span>
                    <span className="value">{formatBytes(selectedDownload.sizeBytes)}</span>
                  </div>
                  <div className="meta-item">
                    <span className="label">Download Location</span>
                    <span className="value path" title={selectedDownload.filePath}>
                      {selectedDownload.filePath || 'Default Directory'}
                    </span>
                  </div>
                  <div className="meta-item">
                    <span className="label">Source URL</span>
                    <a 
                      href={selectedDownload.originalUrl} 
                      target="_blank" 
                      rel="noopener noreferrer" 
                      className="value url-link"
                      title={selectedDownload.originalUrl}
                    >
                      {selectedDownload.originalUrl || 'Direct stream input'}
                      <ExternalLink size={10} style={{ marginLeft: 4 }} />
                    </a>
                  </div>
                </div>

                <div className="divider" />

                {/* Connection Thread Segments Simulation */}
                <div className="segment-block">
                  <span className="label font-bold">Multi-thread Connection Segments (AB Mode)</span>
                  <div className="segments-grid">
                    {Array.from({ length: 8 }).map((_, idx) => {
                      // Simulate segment progresses
                      let progress = 0;
                      if (selectedDownload.status === 'Completed') progress = 100;
                      else if (selectedDownload.status === 'Downloading') {
                        // segments are ahead or behind depending on index
                        progress = Math.max(0, Math.min(100, Math.round(selectedDownload.progress * (1 + (idx - 3) * 0.1))));
                      }
                      return (
                        <div key={idx} className="segment-bar">
                          <div className="segment-track">
                            <div className="segment-fill" style={{ width: `${progress}%` }} />
                          </div>
                          <span className="segment-num">Ch {idx + 1}</span>
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-8 text-muted">Dividing stream file into 8 concurrent connections to optimize bandwidth.</p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* New Link / Add Download Modal Dialog */}
      <AnimatePresence>
        {isAddModalOpen && (
          <div className="modal-overlay">
            <motion.div 
              className="glass-card modal-content"
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
            >
              <div className="modal-header">
                <h3>Add New Task</h3>
                <button className="close-btn" onClick={() => {
                  setIsAddModalOpen(false);
                  setUrlInput('');
                  setAnalyzedInfo(null);
                }}>
                  <X size={18} />
                </button>
              </div>

              <div className="modal-body">
                <div className="input-group">
                  <label htmlFor="download-url">Download URL</label>
                  <div className="url-input-row">
                    <input 
                      id="download-url"
                      type="text" 
                      placeholder="Paste YouTube, TikTok, or Direct download file URL..." 
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                    />
                    <button className="btn-primary" onClick={handleAnalyze} disabled={isAnalyzing || !urlInput}>
                      {isAnalyzing ? <Loader2 size={16} className="animate-spin" /> : 'Analyze'}
                    </button>
                  </div>
                  <p className="input-helper">Supports direct HTTP/HTTPS files (.zip, .pdf, .dmg), Youtube, and TikTok.</p>
                </div>

                {analyzedInfo && (
                  <motion.div 
                    className="analysis-results animate-fade-in"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                  >
                    <div className="divider" />
                    
                    {/* Media metadata display */}
                    <div className="media-preview-box">
                      {analyzedInfo.thumbnailUrl ? (
                        <img 
                          src={analyzedInfo.thumbnailUrl} 
                          alt="thumbnail" 
                          className="media-thumbnail" 
                        />
                      ) : (
                        <div className="media-placeholder-icon">
                          {getFileCategoryIcon(getFileCategory(undefined, customName))}
                          <span>{customName.split('.').pop()?.toUpperCase() || 'DIRECT'}</span>
                        </div>
                      )}
                      <div className="media-info">
                        <span className="source-domain">{analyzedInfo.author}</span>
                        <span className="duration-label">{analyzedInfo.duration}</span>
                      </div>
                    </div>

                    {/* Filename modifier block */}
                    <div className="input-group mt-16">
                      <label htmlFor="rename-input">Save Filename</label>
                      <input 
                        id="rename-input"
                        type="text" 
                        value={customName}
                        onChange={(e) => setCustomName(e.target.value)}
                        placeholder="Enter customized file name..."
                      />
                    </div>

                    {/* Stream selection / options block */}
                    {analyzedInfo.qualities && analyzedInfo.qualities.length > 0 && (
                      <div className="input-group mt-16">
                        <label>Select Stream Quality</label>
                        <div className="qualities-grid">
                          {analyzedInfo.qualities.map((q, idx) => (
                            <div 
                              key={q.tag}
                              className={`quality-badge glass-card ${selectedQuality === q.tag ? 'selected' : ''}`}
                              onClick={() => {
                                setSelectedQuality(q.tag);
                                setIsAudioOnly(q.tag === 'audio');
                              }}
                            >
                              <span className="quality-label">{q.videoQuality}</span>
                              <span className="quality-size">{formatBytes(q.sizeBytes)} ({q.container.toUpperCase()})</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </motion.div>
                )}
              </div>

              <div className="modal-footer">
                <button 
                  className="btn-secondary" 
                  onClick={() => {
                    setIsAddModalOpen(false);
                    setUrlInput('');
                    setAnalyzedInfo(null);
                  }}
                >
                  Cancel
                </button>
                <button 
                  className="btn-primary" 
                  onClick={handleStartDownload}
                  disabled={!urlInput || !analyzedInfo}
                >
                  Start Download
                </button>
              </div>
            </motion.div>
          </div>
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
              style={{ maxWidth: 450 }}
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

      <style>{`
        /* Sidebar Elements */
        .sidebar-brand {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-bottom: 8px;
        }
        .brand-logo {
          width: 32px;
          height: 32px;
          background: linear-gradient(135deg, var(--accent-primary), var(--accent-secondary));
          border-radius: 8px;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .add-url-btn {
          width: 100%;
          justify-content: center;
          height: 40px;
          border-radius: 10px;
          font-size: 14px;
        }
        .nav-section {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .section-title {
          font-size: 10px;
          font-weight: 800;
          color: var(--text-muted);
          letter-spacing: 1.5px;
          text-transform: uppercase;
        }
        .nav-list {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .nav-item {
          display: flex;
          align-items: center;
          padding: 8px 12px;
          border-radius: 8px;
          cursor: pointer;
          color: var(--text-muted);
          transition: all 0.2s ease;
          font-size: 13.5px;
        }
        .nav-item:hover {
          color: white;
          background: rgba(255, 255, 255, 0.03);
        }
        .nav-item.active {
          color: white;
          background: rgba(56, 189, 248, 0.1);
          border-left: 3px solid var(--accent-primary);
          border-radius: 0 8px 8px 0;
          padding-left: 9px;
        }
        .nav-item-label {
          flex: 1;
          margin-left: 12px;
        }
        .nav-item-count {
          font-size: 10px;
          font-weight: 700;
          background: rgba(255, 255, 255, 0.08);
          color: var(--text-muted);
          padding: 2px 6px;
          border-radius: 6px;
        }
        .nav-item.active .nav-item-count {
          background: var(--accent-primary);
          color: #0f172a;
        }
        .mt-auto {
          margin-top: auto;
        }
        .mt-12 {
          margin-top: 12px;
        }
        .mt-16 {
          margin-top: 16px;
        }
        .mt-8 {
          margin-top: 8px;
        }

        /* Throttler and Graph Monitor styles */
        .speed-graph-card {
          padding: 12px;
          background: rgba(255, 255, 255, 0.02) !important;
          border: 1px solid rgba(255, 255, 255, 0.05) !important;
          border-radius: 12px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .graph-header {
          display: flex;
          justify-content: space-between;
          font-size: 11px;
        }
        .graph-title {
          display: flex;
          align-items: center;
          gap: 4px;
          font-weight: 700;
          color: white;
        }
        .graph-value {
          font-weight: 700;
          color: var(--accent-primary);
        }
        .svg-container {
          background: rgba(0, 0, 0, 0.2);
          border-radius: 6px;
          overflow: hidden;
          height: 40px;
        }
        .throttler-header {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 10px;
          font-weight: 700;
          color: var(--text-muted);
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }
        .throttler-segments {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          background: rgba(0, 0, 0, 0.3);
          padding: 2px;
          border-radius: 6px;
        }
        .throttler-segments button {
          background: transparent;
          border: none;
          color: var(--text-muted);
          font-size: 9px;
          font-weight: 600;
          padding: 4px 0;
          border-radius: 4px;
          cursor: pointer;
          transition: all 0.2s ease;
        }
        .throttler-segments button:hover {
          color: white;
        }
        .throttler-segments button.active {
          background: var(--accent-primary);
          color: #0f172a;
          box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
        }

        /* Pane Layouts */
        .flex-row {
          display: flex;
          flex-direction: row;
          gap: 24px;
          height: 100%;
        }
        .downloads-pane {
          flex: 1;
          display: flex;
          flex-direction: column;
          overflow-y: auto;
          padding-right: 4px;
        }
        .pane-wrapper {
          display: flex;
          flex-direction: column;
          gap: 24px;
        }
        .pane-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
        }
        .pane-header h1 {
          font-size: 28px;
          font-weight: 800;
          letter-spacing: -0.5px;
          margin-bottom: 4px;
        }
        .subtitle {
          color: var(--text-muted);
          font-size: 13.5px;
        }
        .outline-btn {
          background: transparent;
          border: 1px solid var(--glass-border);
        }
        .outline-btn:hover {
          background: var(--glass-bg);
          border-color: rgba(255, 255, 255, 0.2);
        }

        /* Toolbar styles */
        .toolbar {
          display: flex;
          justify-content: space-between;
          padding: 8px 12px;
          border-radius: 12px;
          align-items: center;
          gap: 16px;
        }
        .search-box {
          flex: 1;
          display: flex;
          align-items: center;
          gap: 10px;
          background: rgba(0,0,0,0.2);
          border-radius: 8px;
          padding: 8px 12px;
          border: 1px solid rgba(255,255,255,0.03);
          position: relative;
        }
        .search-box input {
          width: 100%;
          border: none;
          background: transparent;
          color: white;
          outline: none;
          font-size: 13.5px;
        }
        .clear-btn {
          border: none;
          background: transparent;
          color: var(--text-muted);
          cursor: pointer;
          display: flex;
          align-items: center;
        }
        .clear-btn:hover {
          color: white;
        }
        .sort-select {
          display: flex;
          align-items: center;
          gap: 8px;
          background: rgba(255, 255, 255, 0.03);
          padding: 6px 12px;
          border-radius: 8px;
          border: 1px solid var(--glass-border);
        }
        .sort-select select {
          background: transparent;
          border: none;
          color: white;
          outline: none;
          font-size: 12.5px;
          cursor: pointer;
          font-weight: 500;
        }
        .sort-select select option {
          background: #0f172a;
        }

        /* Download item list styling */
        .downloads-list {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .download-item {
          padding: 16px;
          border-radius: 14px;
          display: flex;
          flex-direction: column;
          gap: 12px;
          cursor: pointer;
          border-color: rgba(255,255,255,0.05);
        }
        .download-item:hover {
          border-color: rgba(255, 255, 255, 0.15);
          background: rgba(255, 255, 255, 0.06);
        }
        .download-item.selected {
          border-color: var(--accent-primary);
          background: rgba(56, 189, 248, 0.05);
        }
        .item-main {
          display: flex;
          align-items: center;
          gap: 16px;
        }
        .item-icon-box {
          width: 40px;
          height: 40px;
          background: rgba(255, 255, 255, 0.03);
          border: 1px solid rgba(255, 255, 255, 0.05);
          border-radius: 10px;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .item-details {
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 4px;
          overflow: hidden;
        }
        .item-title-row {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .item-title {
          font-weight: 600;
          font-size: 14px;
          color: white;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          max-width: 420px;
        }
        .item-ext-badge {
          font-size: 9px;
          font-weight: 800;
          background: rgba(255, 255, 255, 0.08);
          color: var(--text-muted);
          padding: 2px 4px;
          border-radius: 4px;
        }
        .item-info-row {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 11.5px;
          color: var(--text-muted);
        }
        .status-label {
          font-weight: 700;
          font-size: 10px;
          text-transform: uppercase;
          border-radius: 4px;
          padding: 1px 4px;
        }
        .status-label[data-status="Completed"] { background: rgba(52, 211, 153, 0.1); color: #34d399; }
        .status-label[data-status="Downloading"] { background: rgba(56, 189, 248, 0.1); color: #38bdf8; }
        .status-label[data-status="Pending"] { background: rgba(251, 191, 36, 0.1); color: #fbbf24; }
        .status-label[data-status="Failed"] { background: rgba(248, 113, 113, 0.1); color: #f87171; }
        .status-label[data-status="Cancelled"] { background: rgba(148, 163, 184, 0.1); color: #94a3b8; }
        
        .separator {
          opacity: 0.3;
        }
        .item-info-row .speed {
          color: var(--accent-primary);
          font-weight: 600;
        }
        .item-actions {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .circle-btn {
          width: 32px;
          height: 32px;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.03);
          border: 1px solid var(--glass-border);
          color: var(--text-muted);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: all 0.2s ease;
        }
        .circle-btn:hover {
          background: rgba(255, 255, 255, 0.08);
          color: white;
          transform: scale(1.05);
        }
        .circle-btn.accent {
          color: var(--accent-primary);
          border-color: rgba(56, 189, 248, 0.3);
        }
        .circle-btn.cancel {
          color: #f87171;
          border-color: rgba(248, 113, 113, 0.3);
        }
        
        /* Progress slider indicator */
        .progress-container {
          display: flex;
          align-items: center;
          gap: 12px;
        }
        .progress-bg {
          flex: 1;
          height: 5px;
          background: rgba(255, 255, 255, 0.05);
          border-radius: 3px;
          overflow: hidden;
          position: relative;
        }
        .progress-fill {
          height: 100%;
          border-radius: 3px;
          position: relative;
        }
        
        /* Segment simulation background run */
        .progress-fill.animating::after {
          content: '';
          position: absolute;
          top: 0; left: 0; bottom: 0; right: 0;
          background: linear-gradient(
            90deg,
            rgba(255,255,255,0) 0%,
            rgba(255,255,255,0.15) 50%,
            rgba(255,255,255,0) 100%
          );
          animation: connectionRun 2s infinite linear;
        }
        @keyframes connectionRun {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(100%); }
        }

        .progress-percent {
          font-size: 11px;
          font-weight: 700;
          color: var(--text-muted);
          width: 32px;
          text-align: right;
        }

        /* Empty state */
        .empty-state {
          padding: 48px;
          text-align: center;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 12px;
          color: var(--text-muted);
        }
        .empty-icon {
          color: rgba(255, 255, 255, 0.1);
          margin-bottom: 12px;
        }
        .empty-state h3 {
          color: white;
          font-size: 18px;
          font-weight: 600;
        }

        /* Inspector Details panel style */
        .inspector-panel {
          width: 300px;
          height: 100%;
          border-radius: 16px;
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 16px;
          overflow-y: auto;
        }
        .inspector-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .close-btn {
          border: none;
          background: transparent;
          color: var(--text-muted);
          cursor: pointer;
        }
        .close-btn:hover {
          color: white;
        }
        .meta-block {
          display: flex;
          flex-direction: column;
          align-items: center;
          text-align: center;
          gap: 12px;
          padding: 16px 0;
        }
        .inspector-file-icon {
          width: 56px;
          height: 56px;
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.03);
          border: 1px solid var(--glass-border);
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .inspector-file-icon svg {
          width: 24px;
          height: 24px;
        }
        .inspector-filename {
          font-weight: 700;
          font-size: 13.5px;
          color: white;
          word-break: break-all;
        }
        .inspector-status {
          font-size: 10px;
          font-weight: 800;
          padding: 2px 8px;
          border-radius: 6px;
        }
        .inspector-status[data-status="Completed"] { background: rgba(52, 211, 153, 0.1); color: #34d399; }
        .inspector-status[data-status="Downloading"] { background: rgba(56, 189, 248, 0.1); color: #38bdf8; }
        .inspector-status[data-status="Pending"] { background: rgba(251, 191, 36, 0.1); color: #fbbf24; }
        .inspector-status[data-status="Failed"] { background: rgba(248, 113, 113, 0.1); color: #f87171; }
        .inspector-status[data-status="Cancelled"] { background: rgba(148, 163, 184, 0.1); color: #94a3b8; }
        
        .divider {
          height: 1px;
          background: rgba(255, 255, 255, 0.06);
          width: 100%;
        }
        .meta-list {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .meta-item {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .meta-item .label {
          font-size: 10px;
          font-weight: 800;
          color: var(--text-muted);
          text-transform: uppercase;
        }
        .meta-item .value {
          font-size: 12.5px;
          color: white;
          font-weight: 500;
        }
        .meta-item .value.path {
          font-family: monospace;
          word-break: break-all;
          font-size: 11px;
          color: var(--text-muted);
        }
        .meta-item .value.url-link {
          color: var(--accent-primary);
          text-decoration: none;
          word-break: break-all;
          font-size: 11.5px;
          display: flex;
          align-items: center;
        }
        .meta-item .value.url-link:hover {
          text-decoration: underline;
        }

        /* Concurrent Thread Visualizer */
        .segment-block {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .segment-block .label {
          font-size: 10px;
          font-weight: 800;
          color: var(--text-muted);
          text-transform: uppercase;
        }
        .segments-grid {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 8px;
        }
        .segment-bar {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .segment-track {
          flex: 1;
          height: 6px;
          background: rgba(0,0,0,0.3);
          border-radius: 3px;
          overflow: hidden;
        }
        .segment-fill {
          height: 100%;
          background: var(--accent-primary);
          border-radius: 3px;
        }
        .segment-num {
          font-size: 9px;
          font-weight: 600;
          color: var(--text-muted);
          width: 24px;
        }

        /* Modal Overlay & Custom Analysis Dialog styles */
        .modal-overlay {
          position: fixed;
          top: 0; left: 0; right: 0; bottom: 0;
          background: rgba(0, 0, 0, 0.7);
          backdrop-filter: blur(8px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
        }
        .modal-content {
          width: 520px;
          max-width: 90vw;
          padding: 24px;
          border-radius: 16px;
          border-color: rgba(255, 255, 255, 0.1);
        }
        .modal-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 20px;
        }
        .modal-header h3 {
          font-size: 20px;
          font-weight: 700;
        }
        .modal-body {
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .input-group {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .input-group label {
          font-size: 11px;
          font-weight: 800;
          color: var(--text-muted);
          text-transform: uppercase;
        }
        .url-input-row {
          display: flex;
          gap: 10px;
        }
        .url-input-row input, .input-group input {
          flex: 1;
          background: rgba(0, 0, 0, 0.2);
          border: 1px solid var(--glass-border);
          border-radius: 8px;
          padding: 10px 12px;
          color: white;
          font-size: 13.5px;
          outline: none;
        }
        .url-input-row input:focus, .input-group input:focus {
          border-color: var(--accent-primary);
        }
        .input-helper {
          font-size: 11px;
          color: var(--text-muted);
        }
        
        /* Media Preview card in Modal */
        .media-preview-box {
          display: flex;
          gap: 16px;
          background: rgba(0,0,0,0.15);
          padding: 12px;
          border-radius: 10px;
          border: 1px solid rgba(255,255,255,0.03);
          align-items: center;
        }
        .media-thumbnail {
          width: 96px;
          aspect-ratio: 16/9;
          object-fit: cover;
          border-radius: 6px;
        }
        .media-placeholder-icon {
          width: 96px;
          height: 54px;
          background: rgba(255,255,255,0.03);
          border-radius: 6px;
          border: 1px dashed rgba(255,255,255,0.1);
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 4px;
        }
        .media-placeholder-icon span {
          font-size: 9px;
          font-weight: 800;
          color: var(--text-muted);
        }
        .media-info {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .source-domain {
          font-size: 13.5px;
          font-weight: 700;
          color: white;
        }
        .duration-label {
          font-size: 11px;
          color: var(--text-muted);
        }

        /* Selection qualities list badges */
        .qualities-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
          gap: 8px;
          max-height: 120px;
          overflow-y: auto;
          padding-right: 2px;
        }
        .quality-badge {
          padding: 10px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 2px;
          cursor: pointer;
          background: rgba(255,255,255,0.02) !important;
          border: 1px solid var(--glass-border) !important;
          border-radius: 8px;
          transition: all 0.2s ease;
        }
        .quality-badge:hover {
          background: rgba(255,255,255,0.05) !important;
          border-color: rgba(255,255,255,0.2) !important;
        }
        .quality-badge.selected {
          border-color: var(--accent-primary) !important;
          background: rgba(56, 189, 248, 0.08) !important;
          box-shadow: 0 0 10px rgba(56, 189, 248, 0.1);
        }
        .quality-label {
          font-size: 12px;
          font-weight: 700;
          color: white;
        }
        .quality-size {
          font-size: 9.5px;
          color: var(--text-muted);
        }

        .modal-footer {
          display: flex;
          justify-content: flex-end;
          gap: 12px;
          margin-top: 24px;
        }

        /* Preference layout specs */
        .settings-panel {
          display: flex;
          flex-direction: column;
          gap: 24px;
        }
        .settings-panel h1 {
          font-size: 28px;
          font-weight: 800;
          letter-spacing: -0.5px;
          margin-bottom: 4px;
        }
        .settings-section {
          padding: 20px;
          display: flex;
          flex-direction: column;
          gap: 12px;
          border-color: rgba(255,255,255,0.05);
        }
        .section-subtitle {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 16px;
          font-weight: 700;
          color: white;
        }
        .settings-section p {
          color: var(--text-muted);
          font-size: 13px;
        }
        .folder-picker {
          display: flex;
          gap: 12px;
        }
        .folder-display {
          flex: 1;
          background: rgba(0, 0, 0, 0.2);
          border: 1px solid var(--glass-border);
          border-radius: 8px;
          padding: 10px 12px;
          font-size: 13px;
          color: var(--text-muted);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          line-height: 20px;
        }
        .diagnostics-grid {
          display: flex;
          flex-direction: column;
          gap: 8px;
          background: rgba(0, 0, 0, 0.15);
          padding: 12px;
          border-radius: 8px;
        }
        .diagnostic-item {
          display: flex;
          justify-content: space-between;
          font-size: 12.5px;
        }
        .diagnostic-item .label {
          color: var(--text-muted);
        }
        .diagnostic-item .val {
          color: white;
          font-weight: 600;
        }
      `}</style>
    </div>
  );
};

const NavItem: React.FC<{ 
  icon: React.ReactNode; 
  label: string; 
  active: boolean; 
  count?: number; 
  onClick: () => void 
}> = ({ icon, label, active, count, onClick }) => (
  <div className={`nav-item ${active ? 'active' : ''}`} onClick={onClick}>
    {icon}
    <span className="nav-item-label">{label}</span>
    {count !== undefined && count > 0 && (
      <span className="nav-item-count">{count}</span>
    )}
  </div>
);

export default App;
