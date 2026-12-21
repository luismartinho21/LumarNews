import React, { useState, useEffect, useRef } from "react";

const MALE_VOICE_NAMES = [
  "duarte",
  "cristiano",
  "tiago",
  "helder",
  "hélder",
  "antonio",
  "antónio",
  "ricardo",
  "daniel",
  "pedro",
  "paulo",
  "diogo",
  "joao",
  "joão",
  "miguel",
  "male",
];

const PREMIUM_KEYWORDS = ["natural", "online", "neural", "premium", "enhanced", "google"];

function pickBestMalePtVoice(voices) {
  if (!voices || voices.length === 0) return null;

  const ptVoices = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith("pt"));
  if (ptVoices.length === 0) return null;

  const isPtPt = (v) => v.lang.toLowerCase() === "pt-pt";
  const isPremium = (v) => {
    const n = v.name.toLowerCase();
    return PREMIUM_KEYWORDS.some((k) => n.includes(k));
  };
  const isMale = (v) => {
    const n = v.name.toLowerCase();
    return MALE_VOICE_NAMES.some((m) => n.includes(m));
  };

  // 1. Voz humana/natural masculina em pt-PT (ex: Microsoft Duarte Online Natural)
  return (
    ptVoices.find((v) => isPtPt(v) && isPremium(v) && isMale(v)) ||
    // 2. Voz humana/natural masculina em qualquer português (ex: Microsoft Antonio Online Natural)
    ptVoices.find((v) => isPremium(v) && isMale(v)) ||
    // 3. Voz masculina local em pt-PT
    ptVoices.find((v) => isPtPt(v) && isMale(v)) ||
    // 4. Voz masculina local em qualquer português
    ptVoices.find((v) => isMale(v)) ||
    // 5. Qualquer voz natural/online em pt-PT
    ptVoices.find((v) => isPtPt(v) && isPremium(v)) ||
    // 6. Qualquer voz natural/online em português
    ptVoices.find((v) => isPremium(v)) ||
    // 7. Fallback pt-PT ou primeira voz pt disponível
    ptVoices.find((v) => isPtPt(v)) ||
    ptVoices[0]
  );
}

function splitIntoChunks(text, maxLength = 180) {
  if (!text) return [];
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];

  const rawSentences = clean.match(/[^.!?]+[.!?]*/g) || [clean];
  const chunks = [];

  for (const sentence of rawSentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;

    if (trimmed.length <= maxLength) {
      chunks.push(trimmed);
    } else {
      // Dividir frases longas em pausas naturais (vírgulas/ponto e vírgula) ou espaços
      const parts = trimmed.split(/(?<=[,;:])\s+/);
      let current = "";

      for (const part of parts) {
        if ((current + " " + part).trim().length <= maxLength) {
          current = (current + " " + part).trim();
        } else {
          if (current) chunks.push(current);
          if (part.length <= maxLength) {
            current = part;
          } else {
            const words = part.split(" ");
            current = "";
            for (const word of words) {
              if ((current + " " + word).trim().length <= maxLength) {
                current = (current + " " + word).trim();
              } else {
                if (current) chunks.push(current);
                current = word;
              }
            }
          }
        }
      }
      if (current) chunks.push(current);
    }
  }

  return chunks;
}

function DailyDigest({ news }) {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [digestText, setDigestText] = useState("");
  const [sentences, setSentences] = useState([]);
  const [isExpanded, setIsExpanded] = useState(false);

  // Refs para controlar a fila de áudio (Duarte Neural + fallback Web Speech)
  const isCancelled = useRef(false);
  const currentAudio = useRef(null);
  const currentAudioUrl = useRef(null);
  const currentUtterance = useRef(null);
  const voicesRef = useRef([]);
  const startTimeoutRef = useRef(null);
  const abortControllerRef = useRef(null);
  const usingWebSpeechRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;

    const loadVoices = () => {
      const available = window.speechSynthesis.getVoices();
      if (available && available.length > 0) {
        voicesRef.current = available;
      }
    };

    loadVoices();
    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);

    return () => {
      isCancelled.current = true;
      if (startTimeoutRef.current) clearTimeout(startTimeoutRef.current);
      if (abortControllerRef.current) abortControllerRef.current.abort();
      if (currentAudio.current) {
        currentAudio.current.pause();
        currentAudio.current = null;
      }
      if (currentAudioUrl.current) {
        URL.revokeObjectURL(currentAudioUrl.current);
        currentAudioUrl.current = null;
      }
      window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
      window.speechSynthesis.cancel();
    };
  }, []);

  useEffect(() => {
    if (!news || news.length === 0) {
      setDigestText("Não há notícias suficientes para gerar o resumo do dia.");
      setSentences([]);
      return;
    }

    // Algoritmo: Falar de tudo um pouco
    // Ignorar lixo (notícias de áudio genéricas da RTP/Observador que não têm texto real)
    const validNews = news.filter((n) => {
      const text = (n.title + " " + n.content).toLowerCase();
      return (
        !text.includes("rádio observador") &&
        !text.includes("noticiário antena") &&
        !text.includes("aconteça o que acontecer") &&
        !text.includes("podcast")
      );
    });

    // Algoritmo: Falar de tudo um pouco (Versão Alargada)
    // Escolhemos até 12 notícias Gerais (Mundo, Política, etc) e até 8 de Desporto. (Total: 20 notícias)
    const sportsNews = validNews.filter((n) => n.category === "Desporto");
    const generalNews = validNews.filter((n) => n.category !== "Desporto");

    const selectedNews = [
      ...generalNews.slice(0, 12),
      ...sportsNews.slice(0, 8),
    ].sort((a, b) => b.dateObj - a.dateObj); // Misturar ordenando por data recente

    const textArray = [];
    let fullText =
      "Bem-vindo à LumarNews. Aqui tens o resumo das principais notícias. ";

    selectedNews.forEach((article, index) => {
      let intro = "";
      if (index === 0) intro = "A começar, ";
      else if (
        article.category === "Desporto" &&
        index > 0 &&
        selectedNews[index - 1].category !== "Desporto"
      ) {
        intro = "No mundo do desporto, ";
      } else {
        intro = index % 2 === 0 ? "Além disso, " : "Entretanto, ";
      }

      const sourceTxt = article.source ? `segundo o ${article.source}, ` : "";
      const text = `${intro}${sourceTxt}${article.title}. ${article.content}`;

      textArray.push(text);
      fullText += text + " ";
    });

    fullText +=
      "E este foi o teu resumo informativo da LumarNews. Volta mais tarde para mais atualizações!";

    setDigestText(fullText);
    setSentences(textArray);
  }, [news]);

  const stopSpeech = () => {
    isCancelled.current = true;
    usingWebSpeechRef.current = false;
    if (startTimeoutRef.current) {
      clearTimeout(startTimeoutRef.current);
      startTimeoutRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (currentAudio.current) {
      currentAudio.current.pause();
      currentAudio.current.src = "";
      currentAudio.current = null;
    }
    if (currentAudioUrl.current) {
      URL.revokeObjectURL(currentAudioUrl.current);
      currentAudioUrl.current = null;
    }
    currentUtterance.current = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsLoadingAudio(false);
    setIsSpeaking(false);
    setIsPaused(false);
  };

  const pauseSpeech = () => {
    if (usingWebSpeechRef.current) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.pause();
      }
    } else if (currentAudio.current) {
      currentAudio.current.pause();
    }
    setIsPaused(true);
  };

  const resumeSpeech = () => {
    if (usingWebSpeechRef.current) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.resume();
      }
      setIsPaused(false);
    } else if (currentAudio.current) {
      currentAudio.current
        .play()
        .then(() => setIsPaused(false))
        .catch(() => {});
    }
  };

  const playWithWebSpeechFallback = (text) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setIsLoadingAudio(false);
      setIsSpeaking(false);
      setIsPaused(false);
      return;
    }

    const chunks = splitIntoChunks(text, 180);
    if (chunks.length === 0) {
      setIsLoadingAudio(false);
      setIsSpeaking(false);
      setIsPaused(false);
      return;
    }

    usingWebSpeechRef.current = true;
    const synth = window.speechSynthesis;
    setIsLoadingAudio(false);
    setIsSpeaking(true);
    setIsPaused(false);

    const startQueue = () => {
      if (isCancelled.current) return;

      const voices =
        voicesRef.current.length > 0 ? voicesRef.current : synth.getVoices();
      const selectedVoice = pickBestMalePtVoice(voices);

      let index = 0;

      const speakNext = () => {
        if (isCancelled.current || index >= chunks.length) {
          currentUtterance.current = null;
          usingWebSpeechRef.current = false;
          setIsSpeaking(false);
          setIsPaused(false);
          return;
        }

        const utterance = new SpeechSynthesisUtterance(chunks[index]);
        utterance.lang = selectedVoice?.lang || "pt-PT";
        if (selectedVoice) {
          utterance.voice = selectedVoice;
        }
        utterance.pitch = 0.95;
        utterance.rate = 1.02;

        utterance.onend = () => {
          if (isCancelled.current) return;
          index += 1;
          speakNext();
        };

        utterance.onerror = (event) => {
          if (
            isCancelled.current ||
            event?.error === "canceled" ||
            event?.error === "interrupted"
          ) {
            return;
          }
          index += 1;
          speakNext();
        };

        currentUtterance.current = utterance;
        if (synth.paused) {
          synth.resume();
        }
        synth.speak(utterance);
      };

      speakNext();
    };

    if (synth.speaking || synth.pending) {
      synth.cancel();
      startTimeoutRef.current = setTimeout(startQueue, 80);
    } else {
      startQueue();
    }
  };

  const fetchDuarteAudio = async (chunkText, signal) => {
    const response = await fetch("/.netlify/functions/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: chunkText }),
      signal,
    });

    if (!response.ok) {
      throw new Error(`TTS HTTP ${response.status}`);
    }

    const blob = await response.blob();
    if (!blob || blob.size === 0) {
      throw new Error("Empty audio blob");
    }
    return URL.createObjectURL(blob);
  };

  const toggleSpeech = async () => {
    if (isLoadingAudio) {
      stopSpeech();
      return;
    }

    if (isSpeaking) {
      if (isPaused) {
        resumeSpeech();
      } else {
        pauseSpeech();
      }
      return;
    }

    const chunks = splitIntoChunks(digestText, 420);
    if (chunks.length === 0) return;

    isCancelled.current = false;
    usingWebSpeechRef.current = false;
    setIsPaused(false);
    setIsLoadingAudio(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      // Pré-carrega o primeiro bloco com a voz Duarte Neural
      let nextAudioPromise = fetchDuarteAudio(chunks[0], controller.signal);

      for (let i = 0; i < chunks.length; i++) {
        if (isCancelled.current) break;

        const audioUrl = await nextAudioPromise;
        if (isCancelled.current) {
          URL.revokeObjectURL(audioUrl);
          break;
        }

        // Começa a pré-carregar o bloco seguinte enquanto este toca
        if (i + 1 < chunks.length) {
          nextAudioPromise = fetchDuarteAudio(chunks[i + 1], controller.signal).catch(
            () => null,
          );
        }

        setIsLoadingAudio(false);
        setIsSpeaking(true);

        currentAudioUrl.current = audioUrl;
        const audio = new Audio(audioUrl);
        currentAudio.current = audio;

        await new Promise((resolve, reject) => {
          audio.onended = resolve;
          audio.onerror = reject;
          audio.play().catch(reject);
        });

        URL.revokeObjectURL(audioUrl);
        if (currentAudioUrl.current === audioUrl) {
          currentAudioUrl.current = null;
        }
        if (currentAudio.current === audio) {
          currentAudio.current = null;
        }

        if (i + 1 < chunks.length && !nextAudioPromise) break;
      }

      if (!isCancelled.current) {
        setIsSpeaking(false);
        setIsPaused(false);
        setIsLoadingAudio(false);
      }
    } catch (err) {
      if (isCancelled.current || err?.name === "AbortError") {
        return;
      }
      console.warn("Duarte Neural TTS indisponível, a usar voz do browser:", err);
      playWithWebSpeechFallback(digestText);
    }
  };

  return (
    <div
      className="glass-panel"
      style={{
        position: "fixed",
        bottom: "20px",
        right: "20px",
        width: "340px",
        padding: "1rem",
        borderRadius: "16px",
        boxShadow: "0 8px 32px rgba(0,0,0,0.4)",
        zIndex: 1000,
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        border: "1px solid rgba(255,255,255,0.1)",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <h4 style={{ margin: 0, fontSize: "1.1rem" }}>📻 Rádio Resumo</h4>
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          style={{
            background: "transparent",
            border: "none",
            color: "var(--primary)",
            cursor: "pointer",
            fontSize: "0.9rem",
          }}
        >
          {isExpanded ? "Esconder guião" : "Ver guião"}
        </button>
      </div>

      <p
        style={{
          margin: 0,
          fontSize: "0.85rem",
          color: "var(--text-color)",
          opacity: 0.8,
        }}
      >
        Ouve um mix das melhores notícias de desporto e atualidade.
      </p>

      <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
        <button
          className="btn"
          onClick={toggleSpeech}
          style={{
            fontSize: "1rem",
            padding: "0.8rem 1rem",
            background: isSpeaking && !isPaused ? "transparent" : "var(--primary)",
            color: isSpeaking && !isPaused ? "var(--primary)" : "#fff",
            border: isSpeaking && !isPaused ? "2px solid var(--primary)" : "none",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "0.5rem",
            flex: 1,
          }}
          disabled={!news || news.length === 0}
        >
          {isLoadingAudio ? (
            <>
              <span style={{ fontSize: "1.2rem" }}>⏳</span> A ligar emissão...
            </>
          ) : isSpeaking && !isPaused ? (
            <>
              <span style={{ fontSize: "1.2rem" }}>⏸️</span> Pausar Emissão
            </>
          ) : isPaused ? (
            <>
              <span style={{ fontSize: "1.2rem" }}>▶️</span> Continuar Emissão
            </>
          ) : (
            <>
              <span style={{ fontSize: "1.2rem" }}>🎧</span> Iniciar Rádio
            </>
          )}
        </button>

        {(isSpeaking || isPaused) && (
          <button
            className="btn"
            onClick={stopSpeech}
            title="Parar e voltar ao início"
            aria-label="Parar e voltar ao início"
            style={{
              fontSize: "1.1rem",
              padding: "0.8rem 0.9rem",
              background: "transparent",
              color: "var(--text-color)",
              border: "1px solid rgba(255,255,255,0.2)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            ⏹️
          </button>
        )}
      </div>

      {isExpanded && (
        <div
          style={{
            background: "var(--bg-color)",
            padding: "1rem",
            borderRadius: "8px",
            maxHeight: "200px",
            overflowY: "auto",
            fontSize: "0.85rem",
            lineHeight: "1.5",
            marginTop: "0.5rem",
          }}
        >
          {sentences.length > 0 ? (
            sentences.map((sent, i) => (
              <p key={i} style={{ marginBottom: "0.5rem" }}>
                {sent}
              </p>
            ))
          ) : (
            <p>{digestText}</p>
          )}
        </div>
      )}
    </div>
  );
}

export default DailyDigest;
