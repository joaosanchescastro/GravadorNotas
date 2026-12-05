import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  FlatList,
  TextInput,
  Alert,
  Modal,
  SafeAreaView,
  Platform,
} from 'react-native';
import {
  useAudioRecorder,
  useAudioPlayer,
  useAudioPlayerStatus,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  RecordingPresets,
} from 'expo-audio';
import * as SQLite from 'expo-sqlite';
import * as FileSystem from 'expo-file-system/legacy';


const db = SQLite.openDatabaseSync('notas_voz.db');
const CATEGORIAS = ['Pessoal', 'Trabalho', 'Estudos', 'Ideias'];

export default function App() {
  // Hooks nativos do novo expo-audio
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const player = useAudioPlayer();
  const playerStatus = useAudioPlayerStatus(player);

  const [isRecording, setIsRecording] = useState(false);
  const [playingId, setPlayingId] = useState(null);

  const [audios, setAudios] = useState([]);
  const [titulo, setTitulo] = useState('');
  const [categoriaSelecionada, setCategoriaSelecionada] = useState('Pessoal');

  const [modalVisible, setModalVisible] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [editTitulo, setEditTitulo] = useState('');
  const [editCategoria, setEditCategoria] = useState('');

  useEffect(() => {
    inicializarBanco();
  }, []);

  // Limpa o estado de reprodução quando o áudio chega ao fim
  useEffect(() => {
    if (playerStatus.didJustFinish) {
      setPlayingId(null);
    }
  }, [playerStatus.didJustFinish]);

  const inicializarBanco = () => {
    db.execSync(`
      CREATE TABLE IF NOT EXISTS audios (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        titulo TEXT NOT NULL,
        categoria TEXT NOT NULL,
        caminho_do_arquivo TEXT NOT NULL,
        data TEXT NOT NULL
      );
    `);
    carregarAudios();
  };

  const carregarAudios = () => {
    const resultado = db.getAllSync('SELECT * FROM audios ORDER BY id DESC;');
    setAudios(resultado);
  };

  // GRAVAÇÃO COM EXPO-AUDIO
  const iniciarGravacao = async () => {
    try {
      const permissao = await requestRecordingPermissionsAsync();
      if (!permissao.granted) {
        Alert.alert('Permissão negada', 'Precisamos de acesso ao microfone para gravar.');
        return;
      }

      if (playingId !== null) {
        player.pause();
        setPlayingId(null);
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      await recorder.prepareToRecordAsync();
      recorder.record();
      setIsRecording(true);
    } catch (err) {
      Alert.alert('Erro', 'Não foi possível iniciar a gravação.');
    }
  };

  const pararESalvarGravacao = async () => {
    try {
      await recorder.stop();
      setIsRecording(false);
      const uriTemporaria = recorder.uri;

      if (!uriTemporaria) return;

      const nomeArquivo = `nota_${Date.now()}.m4a`;
      const caminhoPermanente = FileSystem.documentDirectory + nomeArquivo;

      await FileSystem.copyAsync({
      from: uriTemporaria,
      to: caminhoPermanente,
      });


      const tituloFinal = titulo.trim() !== '' ? titulo : `Nota de Voz #${audios.length + 1}`;
      const dataAtual = new Date().toLocaleString('pt-BR');

      db.runSync(
        'INSERT INTO audios (titulo, categoria, caminho_do_arquivo, data) VALUES (?, ?, ?, ?);',
        [tituloFinal, categoriaSelecionada, caminhoPermanente, dataAtual]
      );

      setTitulo('');
      carregarAudios();
    } catch (error) {
      Alert.alert('Erro', 'Falha ao salvar o áudio.');
    }
  };

  // REPRODUÇÃO COM EXPO-AUDIO
  const tocarOuPausarAudio = async (item) => {
    try {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });

      if (playingId === item.id) {
        if (playerStatus.playing) {
          player.pause();
        } else {
          player.play();
        }
        return;
      }

      player.replace({ uri: item.caminho_do_arquivo });
      player.play();
      setPlayingId(item.id);
    } catch (error) {
      Alert.alert('Erro', 'Não foi possível reproduzir este arquivo.');
    }
  };

  const pararReproducao = () => {
    player.pause();
    player.seekTo(0);
    setPlayingId(null);
  };

  // CRUD - UPDATE
  const abrirModalEdicao = (item) => {
    setEditItem(item);
    setEditTitulo(item.titulo);
    setEditCategoria(item.categoria);
    setModalVisible(true);
  };

  const salvarEdicao = () => {
    if (editTitulo.trim() === '') {
      Alert.alert('Atenção', 'O título não pode ficar vazio.');
      return;
    }

    db.runSync(
      'UPDATE audios SET titulo = ?, categoria = ? WHERE id = ?;',
      [editTitulo, editCategoria, editItem.id]
    );

    setModalVisible(false);
    carregarAudios();
  };

  // CRUD - DELETE
  const excluirAudio = (item) => {
    Alert.alert('Excluir Nota', `Deseja apagar "${item.titulo}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          if (playingId === item.id) pararReproducao();
          db.runSync('DELETE FROM audios WHERE id = ?;', [item.id]);
          await FileSystem.deleteAsync(item.caminho_do_arquivo, { idempotent: true });
          carregarAudios();
        },
      },
    ]);
  };

  const renderItem = ({ item }) => {
    const tocandoEste = playingId === item.id;
    const estaPausado = tocandoEste && !playerStatus.playing;

    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitulo}>{item.titulo}</Text>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{item.categoria}</Text>
          </View>
        </View>

        <Text style={styles.cardData}>{item.data}</Text>

        <View style={styles.controlesRow}>
          <TouchableOpacity
            style={[
              styles.btnControle,
              tocandoEste && playerStatus.playing ? styles.btnPause : styles.btnPlay,
            ]}
            onPress={() => tocarOuPausarAudio(item)}
          >
            <Text style={styles.btnTexto}>
              {tocandoEste ? (estaPausado ? '▶ Retomar' : '⏸ Pausar') : '▶ Ouvir'}
            </Text>
          </TouchableOpacity>

          {tocandoEste && (
            <TouchableOpacity style={[styles.btnControle, styles.btnStop]} onPress={pararReproducao}>
              <Text style={styles.btnTexto}>⏹ Parar</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity style={styles.btnAcao} onPress={() => abrirModalEdicao(item)}>
            <Text style={styles.btnEditarTexto}>Editar</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.btnAcao} onPress={() => excluirAudio(item)}>
            <Text style={styles.btnExcluirTexto}>Excluir</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.headerTitle}>🎙️ Notas de Voz</Text>

      <View style={styles.gravadorBox}>
        <TextInput
          style={styles.input}
          placeholder="Título da nota (opcional)..."
          value={titulo}
          onChangeText={setTitulo}
        />

        <View style={styles.categoriasRow}>
          {CATEGORIAS.map((cat) => (
            <TouchableOpacity
              key={cat}
              style={[styles.catChip, categoriaSelecionada === cat && styles.catChipAtivo]}
              onPress={() => setCategoriaSelecionada(cat)}
            >
              <Text style={[styles.catChipTexto, categoriaSelecionada === cat && styles.catChipTextoAtivo]}>
                {cat}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <TouchableOpacity
          style={[styles.btnGravar, isRecording && styles.btnGravando]}
          onPress={isRecording ? pararESalvarGravacao : iniciarGravacao}
        >
          <Text style={styles.btnGravarTexto}>
            {isRecording ? '⏹ Parar e Salvar Nota' : '🔴 Iniciar Gravação'}
          </Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.subtitulo}>Gravações Salvas ({audios.length})</Text>
      <FlatList
        data={audios}
        keyExtractor={(item) => item.id.toString()}
        renderItem={renderItem}
        ListEmptyComponent={<Text style={styles.vazio}>Nenhuma nota gravada ainda.</Text>}
      />

      <Modal visible={modalVisible} transparent animationType="slide">
        <View style={styles.modalFundo}>
          <View style={styles.modalConteudo}>
            <Text style={styles.modalTitulo}>Editar Nota</Text>
            <TextInput
              style={styles.input}
              value={editTitulo}
              onChangeText={setEditTitulo}
              placeholder="Novo título"
            />
            <View style={styles.categoriasRow}>
              {CATEGORIAS.map((cat) => (
                <TouchableOpacity
                  key={cat}
                  style={[styles.catChip, editCategoria === cat && styles.catChipAtivo]}
                  onPress={() => setEditCategoria(cat)}
                >
                  <Text style={[styles.catChipTexto, editCategoria === cat && styles.catChipTextoAtivo]}>
                    {cat}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.modalBotoes}>
              <TouchableOpacity onPress={() => setModalVisible(false)} style={styles.btnCancelar}>
                <Text>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={salvarEdicao} style={styles.btnSalvarModal}>
                <Text style={{ color: '#fff', fontWeight: 'bold' }}>Salvar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
container: { flex: 1, backgroundColor: '#F4F6F9', paddingHorizontal: 16, paddingTop: Platform.OS === 'android' ? 40 : 10 },
headerTitle: { fontSize: 24, fontWeight: 'bold', color: '#1E293B', marginBottom: 15 },
gravadorBox: { backgroundColor: '#FFF', padding: 15, borderRadius: 12, marginBottom: 20, elevation: 2 },
input: { borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 16 },
categoriasRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 15 },
catChip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 20, backgroundColor: '#E2E8F0' },
catChipAtivo: { backgroundColor: '#2563EB' },
catChipTexto: { color: '#475569', fontSize: 13 },
catChipTextoAtivo: { color: '#FFF', fontWeight: 'bold' },
btnGravar: { backgroundColor: '#DC2626', padding: 14, borderRadius: 8, alignItems: 'center' },
btnGravando: { backgroundColor: '#16A34A' },
btnGravarTexto: { color: '#FFF', fontWeight: 'bold', fontSize: 16 },
subtitulo: { fontSize: 18, fontWeight: 'bold', color: '#334155', marginBottom: 10 },
card: { backgroundColor: '#FFF', padding: 14, borderRadius: 10, marginBottom: 10, elevation: 1 },
cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
cardTitulo: { fontSize: 16, fontWeight: 'bold', color: '#0F172A', flex: 1 },
badge: { backgroundColor: '#DBEAFE', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
badgeText: { color: '#1D4ED8', fontSize: 12, fontWeight: '600' },
cardData: { fontSize: 12, color: '#64748B', marginTop: 4, marginBottom: 10 },
controlesRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
btnControle: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 6 },
btnPlay: { backgroundColor: '#2563EB' },
btnPause: { backgroundColor: '#D97706' },
btnStop: { backgroundColor: '#475569' },
btnTexto: { color: '#FFF', fontWeight: '600', fontSize: 13 },
btnAcao: { paddingVertical: 6, paddingHorizontal: 8, marginLeft: 'auto' },
btnEditarTexto: { color: '#2563EB', fontWeight: '600' },
btnExcluirTexto: { color: '#DC2626', fontWeight: '600' },
vazio: { textAlign: 'center', color: '#94A3B8', marginTop: 30 },
modalFundo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
modalConteudo: { backgroundColor: '#FFF', borderRadius: 12, padding: 20 },
modalTitulo: { fontSize: 18, fontWeight: 'bold', marginBottom: 12 },
modalBotoes: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 10 },
btnCancelar: { padding: 10 },
btnSalvarModal: { backgroundColor: '#2563EB', paddingVertical: 10, paddingHorizontal: 18, borderRadius: 8 },
});

