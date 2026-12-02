import { motion } from 'framer-motion';
import { PainelInterativoPessoas } from '@/components/pessoas/PainelInterativoPessoas';

export default function GestaoPessoasPainel() {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16 }}>
      <PainelInterativoPessoas />
    </motion.div>
  );
}
