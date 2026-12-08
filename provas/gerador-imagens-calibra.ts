// Calibracao rapida (imagem pequena, tamanho extrapolado para 6000 x 4000).
import { codificarJpeg } from './gerador-imagens.ts';
for (const r of [8, 20, 40]) for (const p of [8, 12, 16, 24, 32]) console.log('ruido', r, 'passo', p, ((codificarJpeg(1, r, p).length * 25) / 1e6).toFixed(1), 'MB estimado');
