'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import {
  FiMessageSquare, FiGrid, FiNavigation, FiUser, FiBarChart2,
  FiSend, FiMic, FiMicOff, FiUpload, FiDownload, FiTrash2,
  FiCheck, FiX, FiAlertTriangle, FiShield, FiSearch,
  FiChevronRight, FiRefreshCw, FiFile, FiPlus, FiFilter,
  FiPhone, FiPhoneOff, FiClock, FiMapPin, FiDollarSign,
  FiBookmark, FiInfo, FiStar, FiActivity, FiAward,
  FiHeart, FiTrendingUp, FiUsers, FiLayers, FiGlobe
} from 'react-icons/fi'
import {
  MdCompareArrows, MdOutlineDocumentScanner, MdFamilyRestroom,
  MdOutlineEventNote
} from 'react-icons/md'
import { BiTargetLock } from 'react-icons/bi'
import { callAIAgent, uploadFiles } from '@/lib/aiAgent'
import {
  uploadAndTrainDocument,
  getDocuments,
  deleteDocuments
} from '@/lib/ragKnowledgeBase'

// ── Agent IDs ──
const ORCHESTRATOR_ID = '699aa20d524b96c0c11e1cdd'
const VOICE_AGENT_ID = '699aa226f2add1de83c491b5'
const ANALYTICS_AGENT_ID = '699aa226e0f4d17f2c6aee56'
const RAG_ID = '699aa1a03dc9e9e5282826db'

// ── Types ──
interface SchemeCard {
  scheme_name: string
  status: string
  amount: string
  benefits: string
  confidence: number
  category: string
}

interface ArtifactFile {
  file_url: string
  name?: string
  format_type?: string
}

interface ChatMessage {
  id: string
  role: 'user' | 'bot'
  content: string
  schemeCards?: SchemeCard[]
  actionItems?: string[]
  suggestions?: string[]
  files?: ArtifactFile[]
  isLoading?: boolean
  error?: boolean
  intent?: string
  agentsUsed?: string[]
}

interface SavedScheme {
  scheme_name: string
  status: 'eligible' | 'applied' | 'missed' | 'not_eligible'
  amount: string
  benefits: string
  confidence: number
  category: string
  savedAt: string
  deadline?: string
}

interface JourneyItem {
  scheme_name: string
  currentStep: number
  timeline?: string
  notify: boolean
}

interface UserProfile {
  name: string
  age: string
  gender: string
  occupation: string
  income: string
  state: string
  district: string
  block: string
  casteCategory: string
  familySize: string
  language: string
}

interface AnalyticsData {
  summary: {
    total_users: number
    schemes_covered: number
    coverage_percentage: number
    eligible_not_applied: number
    districts_covered: number
  }
  district_analytics: Array<{ district: string; coverage: number; applications: number; gap: number }>
  underutilized_schemes: Array<{ scheme_name: string; eligible_count: number; applied_count: number; utilization_rate: number }>
  recommendations: string[]
  report_text: string
}

interface RAGDoc {
  id?: string
  fileName: string
  fileType: string
  status?: string
}

type TabKey = 'chat' | 'schemes' | 'journey' | 'profile' | 'admin'

const defaultProfile: UserProfile = {
  name: '', age: '', gender: '', occupation: '', income: '',
  state: '', district: '', block: '', casteCategory: '', familySize: '', language: 'English'
}

const JOURNEY_STEPS = ['Eligible', 'Applied', 'Approved', 'Received']

// ── Helpers ──
function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

function safeArray<T>(val: unknown): T[] {
  return Array.isArray(val) ? val : []
}

function parseOrchestratorResult(result: any) {
  const r = result?.response?.result || result?.response || {}
  return {
    intent_detected: r.intent_detected || '',
    agents_used: safeArray<string>(r.agents_used),
    response_text: r.response_text || r.message || r.text || '',
    scheme_cards: safeArray<SchemeCard>(r.scheme_cards),
    action_items: safeArray<string>(r.action_items),
    follow_up_suggestions: safeArray<string>(r.follow_up_suggestions),
    files: safeArray<ArtifactFile>(result?.module_outputs?.artifact_files)
  }
}

function parseAnalyticsResult(result: any): AnalyticsData | null {
  const r = result?.response?.result || result?.response || {}
  if (!r.summary && !r.report_text) return null
  return {
    summary: r.summary || { total_users: 0, schemes_covered: 0, coverage_percentage: 0, eligible_not_applied: 0, districts_covered: 0 },
    district_analytics: safeArray(r.district_analytics),
    underutilized_schemes: safeArray(r.underutilized_schemes),
    recommendations: safeArray<string>(r.recommendations),
    report_text: r.report_text || ''
  }
}

// ── Main Component ──
export default function SahayakApp() {
  const [activeTab, setActiveTab] = useState<TabKey>('chat')
  const [sessionId] = useState(() => typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : genId())

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: genId(),
      role: 'bot',
      content: 'Namaste! I am Sahayak, your government scheme assistant. Ask me about any government scheme, check your eligibility, or verify if a scheme is genuine. How can I help you today?',
      suggestions: ['Check Eligibility', 'Upload Documents', 'Report Scam', 'Life Events']
    }
  ])
  const [chatInput, setChatInput] = useState('')
  const [isSending, setIsSending] = useState(false)
  const chatEndRef = useRef<HTMLDivElement>(null)
  const chatInputRef = useRef<HTMLInputElement>(null)
  const [compareQueue, setCompareQueue] = useState<string[]>([])

  // Voice state
  const [isVoiceActive, setIsVoiceActive] = useState(false)
  const [voiceTranscript, setVoiceTranscript] = useState('')
  const [voiceStatus, setVoiceStatus] = useState('')
  const wsRef = useRef<WebSocket | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const processorRef = useRef<ScriptProcessorNode | null>(null)
  const nextPlayTimeRef = useRef(0)

  // Schemes state
  const [savedSchemes, setSavedSchemes] = useState<SavedScheme[]>([])
  const [schemeFilter, setSchemeFilter] = useState<'all' | 'eligible' | 'applied' | 'missed'>('all')

  // Journey state
  const [journeyItems, setJourneyItems] = useState<JourneyItem[]>([])

  // Profile state
  const [profile, setProfile] = useState<UserProfile>(defaultProfile)
  const [profileSaved, setProfileSaved] = useState(false)
  const [ragDocs, setRagDocs] = useState<RAGDoc[]>([])
  const [uploading, setUploading] = useState(false)
  const [loadingDocs, setLoadingDocs] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Admin state
  const [analyticsData, setAnalyticsData] = useState<AnalyticsData | null>(null)
  const [analyticsLoading, setAnalyticsLoading] = useState(false)
  const [analyticsError, setAnalyticsError] = useState('')
  const [adminFilters, setAdminFilters] = useState({ state: '', district: '', category: '' })

  // ── Load from localStorage ──
  useEffect(() => {
    try {
      const sp = localStorage.getItem('sahayak_profile')
      if (sp) setProfile(JSON.parse(sp))
      const ss = localStorage.getItem('sahayak_schemes')
      if (ss) setSavedSchemes(JSON.parse(ss))
      const sj = localStorage.getItem('sahayak_journey')
      if (sj) setJourneyItems(JSON.parse(sj))
    } catch {}
  }, [])

  // ── Save to localStorage ──
  useEffect(() => {
    try { localStorage.setItem('sahayak_schemes', JSON.stringify(savedSchemes)) } catch {}
  }, [savedSchemes])
  useEffect(() => {
    try { localStorage.setItem('sahayak_journey', JSON.stringify(journeyItems)) } catch {}
  }, [journeyItems])

  // ── Auto scroll chat ──
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // ── Load RAG docs ──
  const loadRagDocs = useCallback(async () => {
    setLoadingDocs(true)
    try {
      const res = await getDocuments(RAG_ID)
      if (res.success && res.documents) {
        setRagDocs(res.documents.map((d: any) => ({
          id: d.id, fileName: d.fileName, fileType: d.fileType, status: d.status
        })))
      }
    } catch {}
    setLoadingDocs(false)
  }, [])

  useEffect(() => {
    if (activeTab === 'profile') {
      loadRagDocs()
    }
  }, [activeTab, loadRagDocs])

  // ── Build profile context ──
  const getProfileContext = useCallback(() => {
    const p = profile
    const parts: string[] = []
    if (p.name) parts.push(`Name: ${p.name}`)
    if (p.age) parts.push(`Age: ${p.age}`)
    if (p.gender) parts.push(`Gender: ${p.gender}`)
    if (p.occupation) parts.push(`Occupation: ${p.occupation}`)
    if (p.income) parts.push(`Annual Income: ${p.income}`)
    if (p.state) parts.push(`State: ${p.state}`)
    if (p.district) parts.push(`District: ${p.district}`)
    if (p.block) parts.push(`Block: ${p.block}`)
    if (p.casteCategory) parts.push(`Caste Category: ${p.casteCategory}`)
    if (p.familySize) parts.push(`Family Size: ${p.familySize}`)
    if (p.language) parts.push(`Language: ${p.language}`)
    return parts.length ? `[User Profile: ${parts.join(', ')}]\n\n` : ''
  }, [profile])

  // ── Send Chat Message ──
  const sendMessage = useCallback(async (text?: string) => {
    const msg = text || chatInput.trim()
    if (!msg || isSending) return
    setChatInput('')
    setIsSending(true)

    const userMsg: ChatMessage = { id: genId(), role: 'user', content: msg }
    const loadingMsgId = genId()
    const loadingMsg: ChatMessage = { id: loadingMsgId, role: 'bot', content: '', isLoading: true }
    setMessages(prev => [...prev, userMsg, loadingMsg])

    try {
      const contextMsg = getProfileContext() + msg
      const result = await callAIAgent(contextMsg, ORCHESTRATOR_ID, { session_id: sessionId })

      if (result.success) {
        const parsed = parseOrchestratorResult(result)
        const botMsg: ChatMessage = {
          id: loadingMsgId,
          role: 'bot',
          content: parsed.response_text,
          schemeCards: parsed.scheme_cards.length > 0 ? parsed.scheme_cards : undefined,
          actionItems: parsed.action_items.length > 0 ? parsed.action_items : undefined,
          suggestions: parsed.follow_up_suggestions.length > 0 ? parsed.follow_up_suggestions : undefined,
          files: parsed.files.length > 0 ? parsed.files : undefined,
          intent: parsed.intent_detected,
          agentsUsed: parsed.agents_used.length > 0 ? parsed.agents_used : undefined
        }
        setMessages(prev => prev.map(m => m.id === loadingMsgId ? botMsg : m))
      } else {
        setMessages(prev => prev.map(m => m.id === loadingMsgId ? {
          ...m, isLoading: false, error: true,
          content: 'Something went wrong. Please tap to retry.'
        } : m))
      }
    } catch {
      setMessages(prev => prev.map(m => m.id === loadingMsgId ? {
        ...m, isLoading: false, error: true,
        content: 'Network error. Please check your connection and retry.'
      } : m))
    }
    setIsSending(false)
  }, [chatInput, isSending, sessionId, getProfileContext])

  // ── Retry Message ──
  const retryMessage = useCallback((msgId: string) => {
    const idx = messages.findIndex(m => m.id === msgId)
    if (idx <= 0) return
    const userMsg = messages[idx - 1]
    if (userMsg?.role === 'user') {
      setMessages(prev => prev.filter(m => m.id !== msgId))
      sendMessage(userMsg.content)
    }
  }, [messages, sendMessage])

  // ── Save Scheme ──
  const saveScheme = useCallback((card: SchemeCard) => {
    setSavedSchemes(prev => {
      if (prev.find(s => s.scheme_name === card.scheme_name)) return prev
      return [...prev, {
        ...card,
        status: (card.status?.toLowerCase()?.includes('eligible') && !card.status?.toLowerCase()?.includes('not')) ? 'eligible' as const : 'not_eligible' as const,
        savedAt: new Date().toISOString()
      }]
    })
  }, [])

  // ── Apply for Scheme ──
  const applyForScheme = useCallback((schemeName: string) => {
    sendMessage(`I want to apply for ${schemeName}. Please generate the application form.`)
    setSavedSchemes(prev => prev.map(s =>
      s.scheme_name === schemeName ? { ...s, status: 'applied' as const } : s
    ))
    setJourneyItems(prev => {
      if (prev.find(j => j.scheme_name === schemeName)) return prev
      return [...prev, { scheme_name: schemeName, currentStep: 1, notify: true }]
    })
  }, [sendMessage])

  // ── Compare Schemes ──
  const toggleCompare = useCallback((schemeName: string) => {
    setCompareQueue(prev => {
      if (prev.includes(schemeName)) return prev.filter(n => n !== schemeName)
      if (prev.length >= 3) return prev
      return [...prev, schemeName]
    })
  }, [])

  const executeCompare = useCallback(() => {
    if (compareQueue.length >= 2) {
      sendMessage(`Compare these schemes side by side: ${compareQueue.join(', ')}`)
      setCompareQueue([])
    }
  }, [compareQueue, sendMessage])

  // ── Voice Agent ──
  const stopVoice = useCallback(() => {
    processorRef.current?.disconnect()
    mediaStreamRef.current?.getTracks().forEach(t => t.stop())
    wsRef.current?.close()
    audioContextRef.current?.close().catch(() => {})
    wsRef.current = null
    audioContextRef.current = null
    mediaStreamRef.current = null
    processorRef.current = null
    setIsVoiceActive(false)
    setVoiceStatus('')
  }, [])

  const startVoice = useCallback(async () => {
    try {
      setVoiceStatus('Connecting...')
      setIsVoiceActive(true)
      setVoiceTranscript('')

      const res = await fetch('https://voice-sip.studio.lyzr.ai/session/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: VOICE_AGENT_ID })
      })
      const data = await res.json()
      if (!data.wsUrl) {
        setVoiceStatus('Failed to start voice session')
        setIsVoiceActive(false)
        return
      }

      const sampleRate = data.audioConfig?.sampleRate || 24000
      const ws = new WebSocket(data.wsUrl)
      wsRef.current = ws

      const actx = new AudioContext({ sampleRate })
      audioContextRef.current = actx
      nextPlayTimeRef.current = actx.currentTime

      ws.onopen = async () => {
        setVoiceStatus('Listening...')
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: { sampleRate, channelCount: 1, echoCancellation: true, noiseSuppression: true }
          })
          mediaStreamRef.current = stream
          const source = actx.createMediaStreamSource(stream)
          const processor = actx.createScriptProcessor(4096, 1, 1)
          processorRef.current = processor

          // Silent gain node to prevent echo feedback
          const silentGain = actx.createGain()
          silentGain.gain.value = 0
          silentGain.connect(actx.destination)
          source.connect(processor)
          processor.connect(silentGain)

          processor.onaudioprocess = (e) => {
            if (ws.readyState !== WebSocket.OPEN) return
            const pcm = e.inputBuffer.getChannelData(0)
            const i16 = new Int16Array(pcm.length)
            for (let i = 0; i < pcm.length; i++) {
              const s = Math.max(-1, Math.min(1, pcm[i]))
              i16[i] = s < 0 ? s * 0x8000 : s * 0x7fff
            }
            const b64 = btoa(String.fromCharCode(...new Uint8Array(i16.buffer)))
            ws.send(JSON.stringify({ type: 'audio', audio: b64, sampleRate }))
          }
        } catch {
          setVoiceStatus('Microphone access denied')
        }
      }

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data)
          if (msg.type === 'transcript') {
            setVoiceTranscript(msg.text || msg.transcript || '')
          } else if (msg.type === 'audio' && msg.audio && actx) {
            const raw = atob(msg.audio)
            const bytes = new Uint8Array(raw.length)
            for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
            const i16 = new Int16Array(bytes.buffer)
            const f32 = new Float32Array(i16.length)
            for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 0x8000
            const buf = actx.createBuffer(1, f32.length, sampleRate)
            buf.copyToChannel(f32, 0)
            const src = actx.createBufferSource()
            src.buffer = buf
            src.connect(actx.destination)
            // Queue audio chunks sequentially
            const now = actx.currentTime
            const startAt = Math.max(now, nextPlayTimeRef.current)
            src.start(startAt)
            nextPlayTimeRef.current = startAt + buf.duration
          } else if (msg.type === 'thinking') {
            setVoiceStatus('Thinking...')
          } else if (msg.type === 'clear') {
            setVoiceTranscript('')
          } else if (msg.type === 'error') {
            setVoiceStatus('Error: ' + (msg.message || 'Unknown'))
          }
        } catch {}
      }

      ws.onclose = () => { stopVoice() }
      ws.onerror = () => {
        setVoiceStatus('Connection error')
        stopVoice()
      }
    } catch {
      setVoiceStatus('Failed to start voice')
      setIsVoiceActive(false)
    }
  }, [stopVoice])

  // ── Profile Save ──
  const saveProfile = useCallback(() => {
    try { localStorage.setItem('sahayak_profile', JSON.stringify(profile)) } catch {}
    setProfileSaved(true)
    setTimeout(() => setProfileSaved(false), 2000)
  }, [profile])

  // ── Doc Upload ──
  const handleDocUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      await uploadAndTrainDocument(RAG_ID, file)
      await loadRagDocs()
    } catch {}
    setUploading(false)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }, [loadRagDocs])

  const handleDocDelete = useCallback(async (fileName: string) => {
    try {
      await deleteDocuments(RAG_ID, [fileName])
      setRagDocs(prev => prev.filter(d => d.fileName !== fileName))
    } catch {}
  }, [])

  // ── Analytics ──
  const generateReport = useCallback(async () => {
    setAnalyticsLoading(true)
    setAnalyticsError('')
    try {
      const filterCtx = [
        adminFilters.state && `State: ${adminFilters.state}`,
        adminFilters.district && `District: ${adminFilters.district}`,
        adminFilters.category && `Category: ${adminFilters.category}`
      ].filter(Boolean).join(', ')
      const msg = `Generate a comprehensive scheme coverage analytics report.${filterCtx ? ` Filters: ${filterCtx}` : ''} Include district-wise coverage, underutilized schemes, and recommendations for improving scheme uptake.`
      const result = await callAIAgent(msg, ANALYTICS_AGENT_ID, { session_id: sessionId })
      if (result.success) {
        const data = parseAnalyticsResult(result)
        if (data) setAnalyticsData(data)
        else setAnalyticsError('Could not parse analytics data. Please try again.')
      } else {
        setAnalyticsError(result.error || 'Failed to generate report.')
      }
    } catch {
      setAnalyticsError('Network error. Please check your connection and retry.')
    }
    setAnalyticsLoading(false)
  }, [adminFilters, sessionId])

  // ── Check Missed Benefits ──
  const checkMissedBenefits = useCallback(() => {
    setActiveTab('chat')
    setTimeout(() => sendMessage('Check what government scheme benefits I might be missing based on my profile.'), 100)
  }, [sendMessage])

  // ═══════════════════════════════════════
  // ── RENDER ──
  // ═══════════════════════════════════════

  return (
    <div className="flex flex-col h-screen bg-white text-black" style={{ fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      {/* ── Header ── */}
      <header className="flex items-center justify-between px-4 py-3 border-b-2 border-black bg-white flex-shrink-0" style={{ minHeight: 56 }}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: 'hsl(220 90% 35%)' }}>
            <FiShield className="text-white" size={22} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-wide" style={{ color: 'hsl(220 90% 35%)' }}>Sahayak</h1>
            <p className="text-xs" style={{ color: 'hsl(0 0% 25%)' }}>Government Scheme Assistant</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="text-sm px-2 py-1 border-2 border-black rounded-lg bg-white font-medium"
            style={{ minHeight: 36 }}
            value={profile.language}
            onChange={e => setProfile(p => ({ ...p, language: e.target.value }))}
            aria-label="Language"
          >
            <option>English</option>
            <option>Hindi</option>
            <option>Telugu</option>
          </select>
        </div>
      </header>

      {/* ── Main Content ── */}
      <main className="flex-1 overflow-hidden">
        {activeTab === 'chat' && renderChatScreen()}
        {activeTab === 'schemes' && renderSchemesScreen()}
        {activeTab === 'journey' && renderJourneyScreen()}
        {activeTab === 'profile' && renderProfileScreen()}
        {activeTab === 'admin' && renderAdminScreen()}
      </main>

      {/* ── Bottom Nav ── */}
      <nav className="flex border-t-2 border-black bg-white flex-shrink-0" style={{ minHeight: 64 }} role="tablist" aria-label="Main navigation">
        {([
          { key: 'chat' as TabKey, icon: FiMessageSquare, label: 'Chat' },
          { key: 'schemes' as TabKey, icon: FiGrid, label: 'Schemes' },
          { key: 'journey' as TabKey, icon: FiNavigation, label: 'Journey' },
          { key: 'profile' as TabKey, icon: FiUser, label: 'Profile' },
          { key: 'admin' as TabKey, icon: FiBarChart2, label: 'Admin' },
        ]).map(tab => (
          <button
            key={tab.key}
            role="tab"
            aria-selected={activeTab === tab.key}
            onClick={() => setActiveTab(tab.key)}
            className="flex-1 flex flex-col items-center justify-center gap-1 transition-colors focus:outline-none focus:ring-2 focus:ring-inset"
            style={{
              minHeight: 64,
              color: activeTab === tab.key ? 'hsl(220 90% 35%)' : 'hsl(0 0% 25%)',
              background: activeTab === tab.key ? 'hsl(220 90% 95%)' : 'transparent',
              fontWeight: activeTab === tab.key ? 700 : 500,
              borderTop: activeTab === tab.key ? '3px solid hsl(220 90% 35%)' : '3px solid transparent',
            }}
          >
            <tab.icon size={22} />
            <span className="text-xs tracking-wide">{tab.label}</span>
          </button>
        ))}
      </nav>

      {/* ── Voice Overlay ── */}
      {isVoiceActive && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center" style={{ background: 'rgba(0,0,0,0.8)' }}>
          <div className="bg-white rounded-2xl p-8 mx-4 max-w-sm w-full text-center border-2 border-black">
            <div className="w-20 h-20 mx-auto rounded-full flex items-center justify-center mb-4" style={{ background: 'hsl(0 85% 40%)' }}>
              <FiMic className="text-white" size={32} />
            </div>
            <p className="text-lg font-bold mb-2" style={{ color: 'hsl(220 90% 35%)' }}>{voiceStatus || 'Voice Active'}</p>
            {voiceTranscript && (
              <p className="text-sm mb-4 px-4 py-2 rounded-lg" style={{ background: 'hsl(0 0% 92%)', color: 'hsl(0 0% 25%)' }}>
                &ldquo;{voiceTranscript}&rdquo;
              </p>
            )}
            <p className="text-sm mb-6" style={{ color: 'hsl(0 0% 25%)' }}>Speak in English, Hindi, or Telugu</p>
            <button
              onClick={stopVoice}
              className="px-6 py-3 rounded-xl text-white font-bold text-lg flex items-center gap-2 mx-auto"
              style={{ background: 'hsl(0 85% 40%)', minHeight: 48 }}
            >
              <FiPhoneOff size={20} /> End Voice
            </button>
          </div>
        </div>
      )}
    </div>
  )

  // ═══════════════════════════════
  // ── CHAT SCREEN ──
  // ═══════════════════════════════
  function renderChatScreen() {
    return (
      <div className="flex flex-col h-full">
        {/* Quick action chips */}
        <div className="flex gap-2 px-4 py-3 overflow-x-auto border-b border-gray-200 flex-shrink-0">
          {[
            { label: 'Check Eligibility', icon: <BiTargetLock size={16} />, msg: 'Check my eligibility for government schemes based on my profile' },
            { label: 'Upload Documents', icon: <MdOutlineDocumentScanner size={16} />, msg: 'Check my document readiness for scheme applications' },
            { label: 'Report Scam', icon: <FiAlertTriangle size={16} />, msg: 'I want to verify if a scheme is genuine or a scam' },
            { label: 'Life Events', icon: <MdFamilyRestroom size={16} />, msg: 'Check for life event based scheme recommendations' },
          ].map(chip => (
            <button
              key={chip.label}
              onClick={() => sendMessage(chip.msg)}
              className="flex items-center gap-2 px-4 py-2 rounded-full border-2 border-black whitespace-nowrap font-medium text-sm transition-colors hover:bg-gray-100 focus:outline-none focus:ring-2"
              style={{ minHeight: 44, color: 'hsl(220 90% 35%)' }}
            >
              {chip.icon}
              {chip.label}
            </button>
          ))}
        </div>

        {/* Compare bar */}
        {compareQueue.length > 0 && (
          <div className="flex items-center gap-2 px-4 py-2 border-b-2 flex-shrink-0" style={{ background: 'hsl(220 90% 95%)', borderColor: 'hsl(220 90% 35%)' }}>
            <MdCompareArrows size={18} style={{ color: 'hsl(220 90% 35%)' }} />
            <span className="text-sm font-medium">{compareQueue.length} selected for comparison</span>
            <div className="flex-1" />
            <button onClick={() => setCompareQueue([])} className="text-sm underline font-medium" style={{ color: 'hsl(0 85% 40%)' }}>Clear</button>
            <button
              onClick={executeCompare}
              disabled={compareQueue.length < 2}
              className="px-3 py-1.5 rounded-lg text-white text-sm font-bold disabled:opacity-50"
              style={{ background: 'hsl(220 90% 35%)', minHeight: 36 }}
            >
              Compare ({compareQueue.length})
            </button>
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {messages.map(msg => (
            <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-fadeIn`}>
              <div className="max-w-[88%]">
                {/* Message bubble */}
                <div
                  className="rounded-2xl px-4 py-3 border-2"
                  style={msg.role === 'user'
                    ? { background: 'hsl(220 90% 35%)', color: 'white', borderColor: 'hsl(220 90% 35%)', borderBottomRightRadius: 4 }
                    : { background: 'hsl(0 0% 96%)', color: 'black', borderColor: 'hsl(0 0% 80%)', borderBottomLeftRadius: 4 }
                  }
                >
                  {msg.isLoading ? (
                    <div className="flex items-center gap-3 py-2">
                      <span className="text-sm font-medium" style={{ color: 'hsl(0 0% 25%)' }}>Sahayak is thinking</span>
                      <span className="flex gap-1">
                        <span className="w-2 h-2 rounded-full dot-1" style={{ background: 'hsl(220 90% 35%)' }} />
                        <span className="w-2 h-2 rounded-full dot-2" style={{ background: 'hsl(220 90% 35%)' }} />
                        <span className="w-2 h-2 rounded-full dot-3" style={{ background: 'hsl(220 90% 35%)' }} />
                      </span>
                    </div>
                  ) : msg.error ? (
                    <button onClick={() => retryMessage(msg.id)} className="flex items-center gap-2 text-sm">
                      <FiAlertTriangle size={16} style={{ color: 'hsl(0 85% 40%)' }} />
                      <span>{msg.content}</span>
                      <FiRefreshCw size={14} style={{ color: 'hsl(220 90% 35%)' }} />
                    </button>
                  ) : (
                    <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  )}
                </div>

                {/* Agent info */}
                {msg.agentsUsed && msg.agentsUsed.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1 px-1">
                    {msg.agentsUsed.map((a, i) => (
                      <span key={i} className="text-xs px-2 py-0.5 rounded-full" style={{ background: 'hsl(0 0% 92%)', color: 'hsl(0 0% 25%)' }}>{a}</span>
                    ))}
                  </div>
                )}

                {/* Scheme Cards */}
                {msg.schemeCards && msg.schemeCards.length > 0 && (
                  <div className="mt-3 space-y-3">
                    {msg.schemeCards.map((card, i) => renderSchemeCard(card, i))}
                  </div>
                )}

                {/* Action Items */}
                {msg.actionItems && msg.actionItems.length > 0 && (
                  <div className="mt-3 p-3 rounded-xl border-2 border-gray-300" style={{ background: 'hsl(45 90% 95%)' }}>
                    <p className="text-xs font-bold mb-2 flex items-center gap-1">
                      <FiCheck size={14} style={{ color: 'hsl(130 70% 30%)' }} /> Next Steps
                    </p>
                    <ul className="space-y-1">
                      {msg.actionItems.map((item, i) => (
                        <li key={i} className="text-sm flex items-start gap-2">
                          <FiChevronRight size={14} className="mt-0.5 flex-shrink-0" style={{ color: 'hsl(220 90% 35%)' }} />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* File Downloads */}
                {msg.files && msg.files.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {msg.files.map((file, i) => (
                      <a
                        key={i}
                        href={file.file_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2 px-4 py-3 rounded-xl border-2 text-sm font-bold transition-colors hover:opacity-80"
                        style={{ borderColor: 'hsl(130 70% 30%)', color: 'hsl(130 70% 30%)', background: 'hsl(130 70% 95%)', minHeight: 48 }}
                      >
                        <FiDownload size={18} /> Download {file.name || 'Application Form'}
                      </a>
                    ))}
                  </div>
                )}

                {/* Suggestions */}
                {msg.suggestions && msg.suggestions.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {msg.suggestions.map((sug, i) => (
                      <button
                        key={i}
                        onClick={() => sendMessage(sug)}
                        className="text-sm px-3 py-2 rounded-full border-2 font-medium transition-colors hover:bg-gray-100"
                        style={{ borderColor: 'hsl(220 90% 35%)', color: 'hsl(220 90% 35%)', minHeight: 40 }}
                      >
                        {sug}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          <div ref={chatEndRef} />
        </div>

        {/* Input bar */}
        <div className="flex-shrink-0 px-4 py-3 border-t-2 border-black bg-white">
          <div className="flex items-center gap-2">
            <input
              ref={chatInputRef}
              type="text"
              placeholder="Ask about any scheme..."
              value={chatInput}
              onChange={e => setChatInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && !e.shiftKey && sendMessage()}
              disabled={isSending}
              className="flex-1 px-4 py-3 border-2 border-black rounded-xl text-base font-medium focus:outline-none focus:ring-2 disabled:opacity-50"
              style={{ minHeight: 48 }}
              aria-label="Type your question"
            />
            <button
              onClick={() => isVoiceActive ? stopVoice() : startVoice()}
              className="p-3 rounded-xl border-2 transition-colors flex-shrink-0"
              style={{
                minHeight: 48, minWidth: 48,
                background: isVoiceActive ? 'hsl(0 85% 40%)' : 'white',
                borderColor: isVoiceActive ? 'hsl(0 85% 40%)' : 'black',
                color: isVoiceActive ? 'white' : 'hsl(220 90% 35%)'
              }}
              aria-label={isVoiceActive ? 'Stop voice' : 'Start voice input'}
            >
              {isVoiceActive ? <FiMicOff size={20} /> : <FiMic size={20} />}
            </button>
            <button
              onClick={() => sendMessage()}
              disabled={!chatInput.trim() || isSending}
              className="p-3 rounded-xl text-white font-bold disabled:opacity-40 transition-colors flex-shrink-0"
              style={{ minHeight: 48, minWidth: 48, background: 'hsl(220 90% 35%)' }}
              aria-label="Send message"
            >
              <FiSend size={20} />
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ── Scheme Card ──
  function renderSchemeCard(card: SchemeCard, idx: number) {
    const isEligible = card.status?.toLowerCase()?.includes('eligible') && !card.status?.toLowerCase()?.includes('not')
    const statusColor = isEligible ? 'hsl(130 70% 30%)' : 'hsl(0 85% 40%)'
    const statusBg = isEligible ? 'hsl(130 70% 95%)' : 'hsl(0 85% 95%)'
    const isInCompare = compareQueue.includes(card.scheme_name)

    return (
      <div key={idx} className="rounded-xl border-2 border-black p-4 bg-white animate-fadeIn">
        <div className="flex items-start justify-between mb-2">
          <h3 className="text-base font-bold flex-1 pr-2">{card.scheme_name}</h3>
          <span
            className="flex items-center gap-1 text-xs font-bold px-2 py-1 rounded-lg whitespace-nowrap"
            style={{ background: statusBg, color: statusColor, border: `2px solid ${statusColor}` }}
          >
            {isEligible ? <FiCheck size={12} /> : <FiX size={12} />}
            {card.status}
          </span>
        </div>

        {card.confidence > 0 && (
          <div className="mb-2">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-medium" style={{ color: 'hsl(0 0% 25%)' }}>Confidence</span>
              <span className="text-xs font-bold">{Math.round(card.confidence)}%</span>
            </div>
            <div className="w-full h-2 rounded-full" style={{ background: 'hsl(0 0% 88%)' }}>
              <div className="h-2 rounded-full transition-all" style={{ width: `${Math.min(card.confidence, 100)}%`, background: statusColor }} />
            </div>
          </div>
        )}

        {card.amount && (
          <p className="text-sm flex items-center gap-1 mb-1">
            <FiDollarSign size={14} style={{ color: 'hsl(130 70% 30%)' }} />
            <span className="font-bold">{card.amount}</span>
          </p>
        )}
        {card.benefits && <p className="text-sm mb-2" style={{ color: 'hsl(0 0% 25%)' }}>{card.benefits}</p>}
        {card.category && (
          <span className="text-xs px-2 py-0.5 rounded-full mb-3 inline-block" style={{ background: 'hsl(0 0% 92%)', color: 'hsl(0 0% 25%)' }}>
            {card.category}
          </span>
        )}

        <div className="flex gap-2 mt-3">
          <button
            onClick={() => saveScheme(card)}
            className="flex items-center gap-1 px-3 py-2 rounded-lg border-2 text-sm font-bold transition-colors hover:bg-gray-50"
            style={{ borderColor: 'hsl(220 90% 35%)', color: 'hsl(220 90% 35%)', minHeight: 40 }}
          >
            <FiBookmark size={14} /> Save
          </button>
          <button
            onClick={() => toggleCompare(card.scheme_name)}
            className="flex items-center gap-1 px-3 py-2 rounded-lg border-2 text-sm font-bold transition-colors"
            style={{
              borderColor: isInCompare ? 'hsl(130 70% 30%)' : 'hsl(0 0% 60%)',
              color: isInCompare ? 'hsl(130 70% 30%)' : 'hsl(0 0% 40%)',
              background: isInCompare ? 'hsl(130 70% 95%)' : 'transparent',
              minHeight: 40
            }}
          >
            <MdCompareArrows size={14} /> {isInCompare ? 'Selected' : 'Compare'}
          </button>
          <button
            onClick={() => applyForScheme(card.scheme_name)}
            className="flex-1 flex items-center justify-center gap-1 px-3 py-2 rounded-lg text-white text-sm font-bold"
            style={{ background: 'hsl(130 70% 30%)', minHeight: 40 }}
          >
            <FiChevronRight size={14} /> Apply
          </button>
        </div>
      </div>
    )
  }

  // ═══════════════════════════════
  // ── MY SCHEMES SCREEN ──
  // ═══════════════════════════════
  function renderSchemesScreen() {
    const filtered = schemeFilter === 'all' ? savedSchemes : savedSchemes.filter(s => s.status === schemeFilter)

    return (
      <div className="flex flex-col h-full">
        {/* Filter tabs */}
        <div className="flex border-b-2 border-gray-200 flex-shrink-0">
          {(['all', 'eligible', 'applied', 'missed'] as const).map(f => (
            <button
              key={f}
              onClick={() => setSchemeFilter(f)}
              className="flex-1 py-3 text-sm font-bold capitalize transition-colors"
              style={{
                color: schemeFilter === f ? 'hsl(220 90% 35%)' : 'hsl(0 0% 25%)',
                borderBottom: schemeFilter === f ? '3px solid hsl(220 90% 35%)' : '3px solid transparent',
                background: schemeFilter === f ? 'hsl(220 90% 95%)' : 'transparent',
                minHeight: 48
              }}
            >
              {f} {f !== 'all' ? `(${savedSchemes.filter(s => s.status === f).length})` : `(${savedSchemes.length})`}
            </button>
          ))}
        </div>

        {/* Scheme list */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <FiGrid size={48} style={{ color: 'hsl(0 0% 80%)' }} />
              <p className="text-lg font-bold mt-4" style={{ color: 'hsl(0 0% 25%)' }}>No schemes saved yet</p>
              <p className="text-sm mt-1" style={{ color: 'hsl(0 0% 40%)' }}>Chat with Sahayak to discover schemes and save them here.</p>
              <button
                onClick={() => setActiveTab('chat')}
                className="mt-4 px-6 py-3 rounded-xl text-white font-bold"
                style={{ background: 'hsl(220 90% 35%)', minHeight: 48 }}
              >
                Go to Chat
              </button>
            </div>
          ) : (
            filtered.map((scheme, i) => {
              const cfgs: Record<string, { bg: string; cl: string; icon: React.ReactNode; lb: string }> = {
                eligible: { bg: 'hsl(130 70% 95%)', cl: 'hsl(130 70% 30%)', icon: <FiCheck size={14} />, lb: 'Eligible' },
                applied: { bg: 'hsl(220 90% 95%)', cl: 'hsl(220 90% 35%)', icon: <FiSend size={14} />, lb: 'Applied' },
                missed: { bg: 'hsl(45 90% 90%)', cl: 'hsl(45 90% 30%)', icon: <FiAlertTriangle size={14} />, lb: 'Missed' },
                not_eligible: { bg: 'hsl(0 85% 95%)', cl: 'hsl(0 85% 40%)', icon: <FiX size={14} />, lb: 'Not Eligible' },
              }
              const sc = cfgs[scheme.status] || cfgs.eligible
              return (
                <div key={i} className="rounded-xl border-2 border-black p-4 bg-white animate-fadeIn">
                  <div className="flex items-start justify-between mb-2">
                    <h3 className="text-base font-bold flex-1 pr-2">{scheme.scheme_name}</h3>
                    <span className="flex items-center gap-1 text-xs font-bold px-2 py-1 rounded-lg" style={{ background: sc.bg, color: sc.cl, border: `2px solid ${sc.cl}` }}>
                      {sc.icon} {sc.lb}
                    </span>
                  </div>
                  {scheme.amount && <p className="text-sm font-bold mb-1" style={{ color: 'hsl(130 70% 30%)' }}>{scheme.amount}</p>}
                  {scheme.benefits && <p className="text-sm" style={{ color: 'hsl(0 0% 25%)' }}>{scheme.benefits}</p>}
                  <div className="flex gap-2 mt-3">
                    {scheme.status === 'eligible' && (
                      <button
                        onClick={() => applyForScheme(scheme.scheme_name)}
                        className="flex items-center gap-1 px-4 py-2 rounded-lg text-white text-sm font-bold"
                        style={{ background: 'hsl(130 70% 30%)', minHeight: 40 }}
                      >
                        <FiChevronRight size={14} /> Apply Now
                      </button>
                    )}
                    <button
                      onClick={() => setSavedSchemes(prev => prev.filter(s => s.scheme_name !== scheme.scheme_name))}
                      className="flex items-center gap-1 px-3 py-2 rounded-lg border-2 text-sm font-medium"
                      style={{ borderColor: 'hsl(0 85% 40%)', color: 'hsl(0 85% 40%)', minHeight: 40 }}
                    >
                      <FiTrash2 size={14} /> Remove
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>

        {/* CTA */}
        <div className="flex-shrink-0 px-4 py-3 border-t-2 border-gray-200">
          <button
            onClick={checkMissedBenefits}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-white font-bold text-base"
            style={{ background: 'hsl(220 90% 35%)', minHeight: 52 }}
          >
            <FiSearch size={18} /> Check Missed Benefits
          </button>
        </div>
      </div>
    )
  }

  // ═══════════════════════════════
  // ── MY JOURNEY SCREEN ──
  // ═══════════════════════════════
  function renderJourneyScreen() {
    return (
      <div className="flex flex-col h-full overflow-y-auto p-4 space-y-4">
        <h2 className="text-xl font-bold" style={{ color: 'hsl(220 90% 35%)' }}>My Journey</h2>
        <p className="text-sm" style={{ color: 'hsl(0 0% 25%)' }}>Track the progress of your scheme applications.</p>

        {journeyItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <FiNavigation size={48} style={{ color: 'hsl(0 0% 80%)' }} />
            <p className="text-lg font-bold mt-4" style={{ color: 'hsl(0 0% 25%)' }}>No applications yet</p>
            <p className="text-sm mt-1" style={{ color: 'hsl(0 0% 40%)' }}>Apply for a scheme through Chat to track your progress here.</p>
            <button
              onClick={() => setActiveTab('chat')}
              className="mt-4 px-6 py-3 rounded-xl text-white font-bold"
              style={{ background: 'hsl(220 90% 35%)', minHeight: 48 }}
            >
              Discover Schemes
            </button>
          </div>
        ) : (
          journeyItems.map((item, i) => (
            <div key={i} className="rounded-xl border-2 border-black p-4 bg-white animate-fadeIn">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold">{item.scheme_name}</h3>
                <span className="text-xs font-medium px-2 py-1 rounded-lg" style={{ background: 'hsl(220 90% 95%)', color: 'hsl(220 90% 35%)' }}>
                  Step {item.currentStep + 1} of 4
                </span>
              </div>

              {/* Progress steps */}
              <div className="flex items-center gap-0 mb-4">
                {JOURNEY_STEPS.map((step, si) => {
                  const isComplete = si <= item.currentStep
                  const isCurrent = si === item.currentStep
                  return (
                    <React.Fragment key={si}>
                      <div className="flex flex-col items-center flex-1">
                        <div
                          className="w-10 h-10 rounded-full flex items-center justify-center border-2 mb-1 transition-all"
                          style={{
                            background: isComplete ? 'hsl(130 70% 30%)' : 'hsl(0 0% 92%)',
                            borderColor: isCurrent ? 'hsl(220 90% 35%)' : isComplete ? 'hsl(130 70% 30%)' : 'hsl(0 0% 70%)',
                            color: isComplete ? 'white' : 'hsl(0 0% 40%)',
                            boxShadow: isCurrent ? '0 0 0 3px hsl(220 90% 85%)' : 'none'
                          }}
                        >
                          {isComplete ? <FiCheck size={16} /> : <span className="text-xs font-bold">{si + 1}</span>}
                        </div>
                        <span className="text-xs font-medium text-center" style={{ color: isComplete ? 'hsl(130 70% 30%)' : 'hsl(0 0% 40%)' }}>
                          {step}
                        </span>
                      </div>
                      {si < JOURNEY_STEPS.length - 1 && (
                        <div className="h-0.5 flex-1 -mt-5" style={{ background: si < item.currentStep ? 'hsl(130 70% 30%)' : 'hsl(0 0% 80%)' }} />
                      )}
                    </React.Fragment>
                  )
                })}
              </div>

              {/* Controls */}
              <div className="flex items-center justify-between pt-2 border-t border-gray-200">
                <div className="flex items-center gap-2">
                  <FiClock size={14} style={{ color: 'hsl(0 0% 25%)' }} />
                  <span className="text-xs" style={{ color: 'hsl(0 0% 25%)' }}>{item.timeline || 'Timeline pending'}</span>
                </div>
                <div className="flex items-center gap-3">
                  {item.currentStep < 3 && (
                    <button
                      onClick={() => setJourneyItems(prev => prev.map((j, ji) =>
                        ji === i ? { ...j, currentStep: Math.min(j.currentStep + 1, 3) } : j
                      ))}
                      className="text-xs font-bold px-3 py-1.5 rounded-lg border-2"
                      style={{ borderColor: 'hsl(130 70% 30%)', color: 'hsl(130 70% 30%)', minHeight: 32 }}
                    >
                      Advance Step
                    </button>
                  )}
                  <button
                    onClick={() => setJourneyItems(prev => prev.map((j, ji) =>
                      ji === i ? { ...j, notify: !j.notify } : j
                    ))}
                    className="flex items-center gap-1 text-xs font-medium"
                    style={{ color: item.notify ? 'hsl(130 70% 30%)' : 'hsl(0 0% 40%)', minHeight: 32 }}
                    aria-label="Toggle notifications"
                  >
                    {item.notify ? <FiCheck size={14} /> : <FiX size={14} />}
                    Notify
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    )
  }

  // ═══════════════════════════════
  // ── PROFILE SCREEN ──
  // ═══════════════════════════════
  function renderProfileScreen() {
    const fields: Array<{ key: keyof UserProfile; label: string; icon: React.ReactNode; type?: string; options?: string[] }> = [
      { key: 'name', label: 'Full Name', icon: <FiUser size={18} /> },
      { key: 'age', label: 'Age', icon: <FiActivity size={18} />, type: 'number' },
      { key: 'gender', label: 'Gender', icon: <MdFamilyRestroom size={18} />, options: ['', 'Male', 'Female', 'Other'] },
      { key: 'occupation', label: 'Occupation', icon: <FiAward size={18} /> },
      { key: 'income', label: 'Annual Income (INR)', icon: <FiDollarSign size={18} /> },
      { key: 'state', label: 'State', icon: <FiMapPin size={18} /> },
      { key: 'district', label: 'District', icon: <FiMapPin size={18} /> },
      { key: 'block', label: 'Block / Tehsil', icon: <FiMapPin size={18} /> },
      { key: 'casteCategory', label: 'Caste Category', icon: <FiLayers size={18} />, options: ['', 'General', 'OBC', 'SC', 'ST', 'EWS'] },
      { key: 'familySize', label: 'Family Size', icon: <FiUsers size={18} />, type: 'number' },
    ]

    return (
      <div className="flex flex-col h-full overflow-y-auto">
        <div className="p-4 space-y-4">
          <h2 className="text-xl font-bold" style={{ color: 'hsl(220 90% 35%)' }}>My Profile</h2>
          <p className="text-sm" style={{ color: 'hsl(0 0% 25%)' }}>Fill in your details for better scheme matching.</p>

          {/* Language */}
          <div className="flex items-center gap-3 p-3 rounded-xl border-2 border-black bg-white">
            <FiGlobe size={18} style={{ color: 'hsl(220 90% 35%)' }} />
            <label className="text-sm font-bold flex-1">Preferred Language</label>
            <select
              value={profile.language}
              onChange={e => setProfile(p => ({ ...p, language: e.target.value }))}
              className="px-3 py-2 border-2 border-black rounded-lg text-sm font-medium bg-white"
              style={{ minHeight: 40 }}
            >
              <option>English</option>
              <option>Hindi</option>
              <option>Telugu</option>
            </select>
          </div>

          {/* Form fields */}
          <div className="space-y-3">
            {fields.map(f => (
              <div key={f.key} className="flex items-center gap-3 p-3 rounded-xl border-2 border-black bg-white">
                <span style={{ color: 'hsl(220 90% 35%)' }}>{f.icon}</span>
                <div className="flex-1">
                  <label className="text-xs font-bold block mb-1" style={{ color: 'hsl(0 0% 25%)' }}>{f.label}</label>
                  {f.options ? (
                    <select
                      value={profile[f.key]}
                      onChange={e => setProfile(p => ({ ...p, [f.key]: e.target.value }))}
                      className="w-full text-sm font-medium bg-transparent border-0 focus:outline-none"
                      style={{ minHeight: 32 }}
                    >
                      {f.options.map(o => <option key={o} value={o}>{o || 'Select...'}</option>)}
                    </select>
                  ) : (
                    <input
                      type={f.type || 'text'}
                      value={profile[f.key]}
                      onChange={e => setProfile(p => ({ ...p, [f.key]: e.target.value }))}
                      placeholder={`Enter ${f.label.toLowerCase()}`}
                      className="w-full text-sm font-medium bg-transparent border-0 focus:outline-none"
                      style={{ minHeight: 32 }}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Save Button */}
          <button
            onClick={saveProfile}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-white font-bold text-base transition-colors"
            style={{ background: profileSaved ? 'hsl(130 70% 30%)' : 'hsl(220 90% 35%)', minHeight: 52 }}
          >
            {profileSaved ? <><FiCheck size={18} /> Profile Saved</> : <><FiUser size={18} /> Save Profile</>}
          </button>

          {/* Document Upload Section */}
          <div className="mt-6">
            <h3 className="text-lg font-bold mb-3" style={{ color: 'hsl(220 90% 35%)' }}>Knowledge Base Documents</h3>
            <p className="text-sm mb-3" style={{ color: 'hsl(0 0% 25%)' }}>Upload government scheme documents (PDF, DOCX, TXT) to improve scheme matching accuracy.</p>

            <div className="flex gap-2 mb-4">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.txt"
                onChange={handleDocUpload}
                className="hidden"
                aria-label="Upload document"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-black font-bold text-sm disabled:opacity-50"
                style={{ minHeight: 48, color: 'hsl(220 90% 35%)' }}
              >
                {uploading ? (
                  <><FiRefreshCw size={16} className="animate-spin" /> Uploading...</>
                ) : (
                  <><FiUpload size={16} /> Upload Document</>
                )}
              </button>
            </div>

            {/* Document List */}
            {loadingDocs ? (
              <div className="space-y-2">
                {[1, 2].map(i => <div key={i} className="h-14 skeleton rounded-xl" />)}
              </div>
            ) : ragDocs.length === 0 ? (
              <div className="text-center py-8 rounded-xl border-2 border-dashed" style={{ borderColor: 'hsl(0 0% 70%)' }}>
                <FiFile size={32} style={{ color: 'hsl(0 0% 70%)' }} className="mx-auto mb-2" />
                <p className="text-sm" style={{ color: 'hsl(0 0% 40%)' }}>No documents uploaded yet</p>
                <p className="text-xs mt-1" style={{ color: 'hsl(0 0% 55%)' }}>Upload government scheme PDFs for better results</p>
              </div>
            ) : (
              <div className="space-y-2">
                {ragDocs.map((doc, i) => (
                  <div key={i} className="flex items-center gap-3 p-3 rounded-xl border-2 border-gray-300 bg-white">
                    <FiFile size={18} style={{ color: 'hsl(220 90% 35%)' }} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold truncate">{doc.fileName}</p>
                      <p className="text-xs" style={{ color: 'hsl(0 0% 40%)' }}>{doc.fileType?.toUpperCase()}</p>
                    </div>
                    <button
                      onClick={() => handleDocDelete(doc.fileName)}
                      className="p-2 rounded-lg transition-colors hover:bg-red-50"
                      style={{ color: 'hsl(0 85% 40%)', minHeight: 36, minWidth: 36 }}
                      aria-label={`Delete ${doc.fileName}`}
                    >
                      <FiTrash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  // ═══════════════════════════════
  // ── ADMIN DASHBOARD SCREEN ──
  // ═══════════════════════════════
  function renderAdminScreen() {
    return (
      <div className="flex flex-col h-full overflow-y-auto">
        <div className="p-4 space-y-4">
          <h2 className="text-xl font-bold" style={{ color: 'hsl(220 90% 35%)' }}>Admin Dashboard</h2>
          <p className="text-sm" style={{ color: 'hsl(0 0% 25%)' }}>Scheme coverage analytics for administrators and CSC operators.</p>

          {/* Filters */}
          <div className="flex gap-2 flex-wrap">
            <input
              placeholder="State"
              value={adminFilters.state}
              onChange={e => setAdminFilters(f => ({ ...f, state: e.target.value }))}
              className="px-3 py-2 border-2 border-black rounded-lg text-sm font-medium flex-1"
              style={{ minHeight: 44, minWidth: 100 }}
              aria-label="Filter by state"
            />
            <input
              placeholder="District"
              value={adminFilters.district}
              onChange={e => setAdminFilters(f => ({ ...f, district: e.target.value }))}
              className="px-3 py-2 border-2 border-black rounded-lg text-sm font-medium flex-1"
              style={{ minHeight: 44, minWidth: 100 }}
              aria-label="Filter by district"
            />
            <input
              placeholder="Category"
              value={adminFilters.category}
              onChange={e => setAdminFilters(f => ({ ...f, category: e.target.value }))}
              className="px-3 py-2 border-2 border-black rounded-lg text-sm font-medium flex-1"
              style={{ minHeight: 44, minWidth: 100 }}
              aria-label="Filter by category"
            />
          </div>

          {/* Generate Report CTA */}
          <button
            onClick={generateReport}
            disabled={analyticsLoading}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-white font-bold text-base disabled:opacity-60"
            style={{ background: 'hsl(220 90% 35%)', minHeight: 52 }}
          >
            {analyticsLoading ? (
              <><FiRefreshCw size={18} className="animate-spin" /> Generating Report...</>
            ) : (
              <><FiBarChart2 size={18} /> Generate Report</>
            )}
          </button>

          {/* Error */}
          {analyticsError && (
            <div className="flex items-center gap-2 p-3 rounded-xl border-2" style={{ borderColor: 'hsl(0 85% 40%)', background: 'hsl(0 85% 95%)' }}>
              <FiAlertTriangle size={18} style={{ color: 'hsl(0 85% 40%)' }} />
              <p className="text-sm font-medium flex-1" style={{ color: 'hsl(0 85% 40%)' }}>{analyticsError}</p>
              <button onClick={generateReport} className="p-1" aria-label="Retry">
                <FiRefreshCw size={16} style={{ color: 'hsl(0 85% 40%)' }} />
              </button>
            </div>
          )}

          {/* Loading Skeleton */}
          {analyticsLoading && !analyticsData && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                {[1, 2, 3, 4].map(i => <div key={i} className="h-24 skeleton rounded-xl" />)}
              </div>
              <div className="h-48 skeleton rounded-xl" />
              <div className="h-40 skeleton rounded-xl" />
            </div>
          )}

          {/* Analytics Data */}
          {analyticsData && (
            <div className="space-y-4 animate-fadeIn">
              {/* Summary Cards */}
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: 'Total Users', value: analyticsData.summary.total_users, icon: <FiUsers size={20} />, color: 'hsl(220 90% 35%)' },
                  { label: 'Coverage', value: `${Math.round(analyticsData.summary.coverage_percentage)}%`, icon: <FiTrendingUp size={20} />, color: 'hsl(130 70% 30%)' },
                  { label: 'Not Applied', value: analyticsData.summary.eligible_not_applied, icon: <FiAlertTriangle size={20} />, color: 'hsl(45 90% 40%)' },
                  { label: 'Districts', value: analyticsData.summary.districts_covered, icon: <FiMapPin size={20} />, color: 'hsl(280 70% 40%)' },
                ].map((card, i) => (
                  <div key={i} className="rounded-xl border-2 border-black p-4 bg-white">
                    <div className="flex items-center gap-2 mb-2">
                      <span style={{ color: card.color }}>{card.icon}</span>
                      <span className="text-xs font-bold" style={{ color: 'hsl(0 0% 25%)' }}>{card.label}</span>
                    </div>
                    <p className="text-2xl font-bold" style={{ color: card.color }}>{card.value}</p>
                  </div>
                ))}
              </div>

              {/* District Coverage Chart */}
              {analyticsData.district_analytics.length > 0 && (
                <div className="rounded-xl border-2 border-black p-4 bg-white">
                  <h3 className="text-base font-bold mb-3">District-wise Coverage</h3>
                  <div className="space-y-3">
                    {analyticsData.district_analytics.map((d, i) => (
                      <div key={i}>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-sm font-medium">{d.district}</span>
                          <span className="text-sm font-bold">{Math.round(d.coverage)}%</span>
                        </div>
                        <div className="w-full h-3 rounded-full" style={{ background: 'hsl(0 0% 88%)' }}>
                          <div
                            className="h-3 rounded-full transition-all"
                            style={{
                              width: `${Math.min(d.coverage, 100)}%`,
                              background: d.coverage >= 70 ? 'hsl(130 70% 30%)' : d.coverage >= 40 ? 'hsl(45 90% 40%)' : 'hsl(0 85% 40%)'
                            }}
                          />
                        </div>
                        <div className="flex gap-4 mt-1">
                          <span className="text-xs" style={{ color: 'hsl(0 0% 40%)' }}>Applications: {d.applications}</span>
                          <span className="text-xs" style={{ color: 'hsl(0 85% 40%)' }}>Gap: {d.gap}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Underutilized Schemes Table */}
              {analyticsData.underutilized_schemes.length > 0 && (
                <div className="rounded-xl border-2 border-black p-4 bg-white overflow-x-auto">
                  <h3 className="text-base font-bold mb-3">Underutilized Schemes</h3>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b-2 border-black">
                        <th className="text-left py-2 font-bold">Scheme</th>
                        <th className="text-right py-2 font-bold">Eligible</th>
                        <th className="text-right py-2 font-bold">Applied</th>
                        <th className="text-right py-2 font-bold">Rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analyticsData.underutilized_schemes.map((s, i) => (
                        <tr key={i} className="border-b border-gray-200">
                          <td className="py-2 font-medium">{s.scheme_name}</td>
                          <td className="py-2 text-right">{s.eligible_count}</td>
                          <td className="py-2 text-right">{s.applied_count}</td>
                          <td className="py-2 text-right font-bold" style={{ color: s.utilization_rate < 30 ? 'hsl(0 85% 40%)' : 'hsl(130 70% 30%)' }}>
                            {Math.round(s.utilization_rate)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Recommendations */}
              {analyticsData.recommendations.length > 0 && (
                <div className="rounded-xl border-2 border-black p-4 bg-white">
                  <h3 className="text-base font-bold mb-3 flex items-center gap-2">
                    <FiStar size={16} style={{ color: 'hsl(45 90% 40%)' }} /> Recommendations
                  </h3>
                  <ul className="space-y-2">
                    {analyticsData.recommendations.map((rec, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm">
                        <FiChevronRight size={14} className="mt-0.5 flex-shrink-0" style={{ color: 'hsl(220 90% 35%)' }} />
                        {rec}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Report Text */}
              {analyticsData.report_text && (
                <div className="rounded-xl border-2 border-black p-4 bg-white">
                  <h3 className="text-base font-bold mb-2">Full Report</h3>
                  <p className="text-sm whitespace-pre-wrap leading-relaxed" style={{ color: 'hsl(0 0% 25%)' }}>{analyticsData.report_text}</p>
                </div>
              )}
            </div>
          )}

          {/* Empty state */}
          {!analyticsData && !analyticsLoading && !analyticsError && (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <FiBarChart2 size={48} style={{ color: 'hsl(0 0% 80%)' }} />
              <p className="text-lg font-bold mt-4" style={{ color: 'hsl(0 0% 25%)' }}>No report generated yet</p>
              <p className="text-sm mt-1" style={{ color: 'hsl(0 0% 40%)' }}>Click Generate Report to view scheme coverage analytics.</p>
            </div>
          )}
        </div>
      </div>
    )
  }
}
