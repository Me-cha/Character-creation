/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useCallback, useEffect } from 'react';
import { useDropzone } from 'react-dropzone';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Image as ImageIcon, 
  Upload, 
  Sparkles, 
  Download, 
  Trash2, 
  Settings2, 
  History,
  Info,
  AlertCircle,
  Key
} from 'lucide-react';
import { generateImage, ImageGenerationOptions } from './services/geminiService';

// Extend window interface for AI Studio specific functions
declare global {
  interface Window {
    aistudio: {
      hasSelectedApiKey: () => Promise<boolean>;
      openSelectKey: () => Promise<void>;
    };
  }
}

interface HistoryItem {
  id: string;
  prompt: string;
  imageUrl: string;
  timestamp: number;
}

export default function App() {
  const [prompt, setPrompt] = useState('Myra, a 22-year-old Indian woman with warm medium golden-brown skin, large deep brown doe eyes with heavy lids, long dark espresso-brown wavy hair with curtain bangs, full naturally pouty lips, small refined nose, faint freckles on nose bridge. Standing casually with hands in back pockets of light-wash blue jeans, wearing a simple white cropped tank top, soft warm smile, relaxed shoulders, weight on one leg, golden hour sunlight from the left, outdoor rooftop terrace with blurred cityscape background, photorealistic, shot on Sony A7R V 85mm f/1.4, natural skin texture with visible pores.');
  const [referenceImage, setReferenceImage] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [resultImage, setResultImage] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [aspectRatio, setAspectRatio] = useState<ImageGenerationOptions['aspectRatio']>('1:1');
  const [imageSize, setImageSize] = useState<ImageGenerationOptions['imageSize']>('1K');
  const [error, setError] = useState<string | null>(null);
  const [hasApiKey, setHasApiKey] = useState<boolean | null>(null);

  // Check for API key on mount
  useEffect(() => {
    const checkKey = async () => {
      if (window.aistudio) {
        const hasKey = await window.aistudio.hasSelectedApiKey();
        setHasApiKey(hasKey);
      }
    };
    checkKey();
  }, []);

  const handleSelectKey = async () => {
    if (window.aistudio) {
      await window.aistudio.openSelectKey();
      setHasApiKey(true); // Assume success per skill instructions
    }
  };

  const onDrop = useCallback((acceptedFiles: File[]) => {
    const file = acceptedFiles[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        setReferenceImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { 'image/*': [] },
    multiple: false
  } as any);

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    
    setIsGenerating(true);
    setError(null);
    
    try {
      const result = await generateImage({
        prompt,
        referenceImage: referenceImage || undefined,
        aspectRatio,
        imageSize
      });
      
      setResultImage(result.imageUrl);
      
      const newItem: HistoryItem = {
        id: Date.now().toString(),
        prompt,
        imageUrl: result.imageUrl,
        timestamp: Date.now()
      };
      
      setHistory(prev => [newItem, ...prev]);
    } catch (err: any) {
      setError(err.message || 'Failed to generate image. Please try again.');
      if (err.message?.includes('Requested entity was not found')) {
        setHasApiKey(false);
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const downloadImage = (url: string, name: string) => {
    const link = document.createElement('a');
    link.href = url;
    link.download = `${name}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (hasApiKey === false) {
    return (
      <div className="min-h-screen bg-neutral-950 text-neutral-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-neutral-900 border border-neutral-800 rounded-2xl p-8 text-center space-y-6 shadow-2xl">
          <div className="w-16 h-16 bg-blue-500/10 rounded-full flex items-center justify-center mx-auto">
            <Key className="w-8 h-8 text-blue-400" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-bold">API Key Required</h1>
            <p className="text-neutral-400">
              To use Gemini 3.1 Flash Image, you must select an API key from a paid Google Cloud project.
            </p>
          </div>
          <button
            onClick={handleSelectKey}
            className="w-full bg-blue-600 hover:bg-blue-500 text-white font-semibold py-3 px-6 rounded-xl transition-all flex items-center justify-center gap-2 group"
          >
            Select API Key
            <Sparkles className="w-4 h-4 group-hover:rotate-12 transition-transform" />
          </button>
          <p className="text-xs text-neutral-500">
            Learn more about <a href="https://ai.google.dev/gemini-api/docs/billing" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">billing and API keys</a>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 selection:bg-blue-500/30">
      {/* Header */}
      <header className="border-b border-neutral-800 bg-neutral-950/50 backdrop-blur-xl sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-purple-600 rounded-lg flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-xl font-bold tracking-tight">Myra AI Studio</h1>
          </div>
          <div className="flex items-center gap-4">
            <button className="p-2 hover:bg-neutral-800 rounded-full transition-colors">
              <History className="w-5 h-5 text-neutral-400" />
            </button>
            <button className="p-2 hover:bg-neutral-800 rounded-full transition-colors">
              <Settings2 className="w-5 h-5 text-neutral-400" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column: Input & Config */}
        <div className="lg:col-span-5 space-y-8">
          {/* Reference Image Section */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-neutral-400 uppercase tracking-wider flex items-center gap-2">
                <ImageIcon className="w-4 h-4" />
                Character Reference
              </h2>
              {referenceImage && (
                <button 
                  onClick={() => setReferenceImage(null)}
                  className="text-xs text-red-400 hover:text-red-300 flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              )}
            </div>
            
            <div 
              {...getRootProps()} 
              className={`
                relative aspect-video rounded-2xl border-2 border-dashed transition-all cursor-pointer overflow-hidden
                ${isDragActive ? 'border-blue-500 bg-blue-500/5' : 'border-neutral-800 hover:border-neutral-700 bg-neutral-900/50'}
              `}
            >
              <input {...getInputProps()} />
              {referenceImage ? (
                <img 
                  src={referenceImage} 
                  alt="Reference" 
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 space-y-2">
                  <Upload className="w-8 h-8 text-neutral-500" />
                  <div>
                    <p className="text-sm font-medium">Upload character sheet</p>
                    <p className="text-xs text-neutral-500">Drag & drop or click to browse</p>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Prompt Section */}
          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-neutral-400 uppercase tracking-wider flex items-center gap-2">
              <Sparkles className="w-4 h-4" />
              Prompt
            </h2>
            <div className="relative">
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Describe the scene, pose, and lighting..."
                className="w-full h-48 bg-neutral-900 border border-neutral-800 rounded-2xl p-4 text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none resize-none transition-all"
              />
              <div className="absolute bottom-3 right-3 text-xs text-neutral-500">
                {prompt.length} characters
              </div>
            </div>
          </section>

          {/* Settings Section */}
          <section className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-xs font-medium text-neutral-500 uppercase">Aspect Ratio</label>
                <select 
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as any)}
                  className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="1:1">1:1 Square</option>
                  <option value="4:3">4:3 Landscape</option>
                  <option value="3:4">3:4 Portrait</option>
                  <option value="16:9">16:9 Cinematic</option>
                  <option value="9:16">9:16 Mobile</option>
                  <option value="4:1">4:1 Panoramic</option>
                </select>
              </div>
              <div className="space-y-2">
                <label className="text-xs font-medium text-neutral-500 uppercase">Image Size</label>
                <select 
                  value={imageSize}
                  onChange={(e) => setImageSize(e.target.value as any)}
                  className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="512px">512px (Fast)</option>
                  <option value="1K">1K (Standard)</option>
                  <option value="2K">2K (High)</option>
                  <option value="4K">4K (Ultra)</option>
                </select>
              </div>
            </div>

            <button
              onClick={handleGenerate}
              disabled={isGenerating || !prompt.trim()}
              className={`
                w-full py-4 rounded-2xl font-bold text-lg flex items-center justify-center gap-2 transition-all
                ${isGenerating 
                  ? 'bg-neutral-800 text-neutral-500 cursor-not-allowed' 
                  : 'bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white shadow-lg shadow-blue-500/20 active:scale-[0.98]'
                }
              `}
            >
              {isGenerating ? (
                <>
                  <div className="w-5 h-5 border-2 border-neutral-500 border-t-transparent rounded-full animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <Sparkles className="w-5 h-5" />
                  Generate Image
                </>
              )}
            </button>
          </section>

          {error && (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl flex items-start gap-3"
            >
              <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
              <p className="text-sm text-red-200">{error}</p>
            </motion.div>
          )}
        </div>

        {/* Right Column: Result & History */}
        <div className="lg:col-span-7 space-y-8">
          {/* Result Display */}
          <section className="bg-neutral-900/30 border border-neutral-800 rounded-3xl overflow-hidden min-h-[500px] flex flex-col">
            <div className="p-4 border-b border-neutral-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-neutral-400 uppercase tracking-wider">Result</h2>
              {resultImage && (
                <button 
                  onClick={() => downloadImage(resultImage, 'generated-myra')}
                  className="p-2 hover:bg-neutral-800 rounded-lg transition-colors text-blue-400"
                  title="Download"
                >
                  <Download className="w-5 h-5" />
                </button>
              )}
            </div>
            
            <div className="flex-1 flex items-center justify-center p-8">
              <AnimatePresence mode="wait">
                {isGenerating ? (
                  <motion.div 
                    key="loading"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex flex-col items-center gap-4"
                  >
                    <div className="relative w-24 h-24">
                      <div className="absolute inset-0 border-4 border-blue-500/20 rounded-full" />
                      <div className="absolute inset-0 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
                    </div>
                    <div className="text-center space-y-1">
                      <p className="font-medium text-neutral-300">Imagining your request...</p>
                      <p className="text-xs text-neutral-500 italic">"Adding golden hour sunlight to Myra's portrait"</p>
                    </div>
                  </motion.div>
                ) : resultImage ? (
                  <motion.div 
                    key="result"
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="relative group"
                  >
                    <img 
                      src={resultImage} 
                      alt="Generated" 
                      className="max-w-full max-h-[600px] rounded-2xl shadow-2xl"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-4 rounded-2xl">
                      <button 
                        onClick={() => downloadImage(resultImage, 'generated-myra')}
                        className="bg-white text-black px-4 py-2 rounded-full font-semibold flex items-center gap-2 hover:bg-neutral-200 transition-colors"
                      >
                        <Download className="w-4 h-4" />
                        Download
                      </button>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div 
                    key="empty"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="text-center space-y-4 max-w-xs"
                  >
                    <div className="w-16 h-16 bg-neutral-800 rounded-2xl flex items-center justify-center mx-auto">
                      <ImageIcon className="w-8 h-8 text-neutral-600" />
                    </div>
                    <div className="space-y-2">
                      <p className="text-neutral-400">Your generated image will appear here.</p>
                      <p className="text-xs text-neutral-600">Enter a prompt and click generate to start creating.</p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </section>

          {/* History Section */}
          {history.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-sm font-semibold text-neutral-400 uppercase tracking-wider flex items-center gap-2">
                <History className="w-4 h-4" />
                Recent Creations
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {history.map((item) => (
                  <motion.div 
                    key={item.id}
                    layoutId={item.id}
                    className="group relative aspect-square bg-neutral-900 rounded-xl overflow-hidden border border-neutral-800 cursor-pointer"
                    onClick={() => setResultImage(item.imageUrl)}
                  >
                    <img 
                      src={item.imageUrl} 
                      alt="History item" 
                      className="w-full h-full object-cover transition-transform group-hover:scale-110"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity p-3 flex flex-col justify-end">
                      <p className="text-[10px] text-neutral-300 line-clamp-2">{item.prompt}</p>
                    </div>
                  </motion.div>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Footer Info */}
      <footer className="max-w-7xl mx-auto px-4 py-12 border-t border-neutral-900">
        <div className="flex flex-col md:flex-row items-center justify-between gap-6 text-neutral-500 text-sm">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4" />
            <p>Powered by Gemini 3.1 Flash Image</p>
          </div>
          <div className="flex items-center gap-6">
            <a href="#" className="hover:text-neutral-300 transition-colors">Documentation</a>
            <a href="#" className="hover:text-neutral-300 transition-colors">Privacy Policy</a>
            <a href="#" className="hover:text-neutral-300 transition-colors">Terms of Service</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
