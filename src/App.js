import './App.css';
import { useState, useEffect } from 'react';
import { Chessboard } from 'react-chessboard';
import { Chess } from 'chess.js';
import io from 'socket.io-client';

function App() {
  const [game, setGame] = useState(new Chess());
  const [winner, setWinner] = useState(null);
  const [gameOver, setGameOver] = useState(false);
  const [socket, setSocket] = useState(null);
  const [roomId, setRoomId] = useState('');
  const [playerColor, setPlayerColor] = useState('white');
  const [currentTurn, setCurrentTurn] = useState('white');
  const [gameStarted, setGameStarted] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState('disconnected');
  
  // New states for bot mode
  const [gameMode, setGameMode] = useState('menu'); // 'menu', 'multiplayer', 'bot', 'difficulty'
  const [botDifficulty, setBotDifficulty] = useState(5); // 1-10
  const [isThinking, setIsThinking] = useState(false);

  // Helper function to check game over - compatible with different chess.js versions
  const isGameOverCheck = (chessGame) => {
    if (typeof chessGame.isGameOver === 'function') {
      return chessGame.isGameOver();
    } else if (typeof chessGame.game_over === 'function') {
      return chessGame.game_over();
    }
    return false;
  };

  const isCheckmateCheck = (chessGame) => {
    if (typeof chessGame.isCheckmate === 'function') {
      return chessGame.isCheckmate();
    } else if (typeof chessGame.in_checkmate === 'function') {
      return chessGame.in_checkmate();
    }
    return false;
  };

  const isInCheck = (chessGame) => {
    if (typeof chessGame.inCheck === 'function') {
      return chessGame.inCheck();
    } else if (typeof chessGame.in_check === 'function') {
      return chessGame.in_check();
    }
    return false;
  };

  // Initialize socket connection
  useEffect(() => {
    const newSocket = io('http://localhost:3001');
    setSocket(newSocket);

    newSocket.on('connect', () => {
      console.log('✅ Connected to server:', newSocket.id);
      setConnectionStatus('connected');
    });

    newSocket.on('disconnect', () => {
      console.log('❌ Disconnected from server');
      setConnectionStatus('disconnected');
    });

    // Socket event listeners
    newSocket.on('playerAssigned', ({ color, roomId: assignedRoomId }) => {
      console.log(`🎭 Assigned as ${color} player in room ${assignedRoomId}`);
      setPlayerColor(color);
      setRoomId(assignedRoomId);
    });

    newSocket.on('gameStart', ({ position, turn }) => {
      console.log('🎮 Game started!', { position, turn });
      setGame(new Chess(position));
      setCurrentTurn(turn);
      setGameStarted(true);
      setGameOver(false);
      setWinner(null);
    });

    newSocket.on('gameState', ({ position, turn, gameOver: isGameOver }) => {
      console.log('📊 Game state received:', { position, turn, isGameOver });
      setGame(new Chess(position));
      setCurrentTurn(turn);
      if (isGameOver) {
        setGameOver(true);
        setWinner(turn === 'white' ? 'black' : 'white');
      }
    });

    newSocket.on('moveMade', ({ position, turn, gameOver: isGameOver, winner: gameWinner }) => {
      console.log('♟️ Move made:', { position, turn, isGameOver, gameWinner });
      setGame(new Chess(position));
      setCurrentTurn(turn);
      if (isGameOver) {
        setGameOver(true);
        setWinner(gameWinner);
      }
    });

    newSocket.on('invalidMove', (message) => {
      console.log('❌ Invalid move:', message);
      alert(`Invalid move: ${message}`);
    });

    newSocket.on('roomFull', () => {
      console.log('🚫 Room is full');
      alert('Room is full! Try another room.');
    });

    newSocket.on('playerDisconnected', () => {
      console.log('👋 Player disconnected');
      alert('Other player disconnected!');
      setGameStarted(false);
      setGameMode('menu');
    });

    return () => {
      console.log('🔌 Closing socket connection');
      newSocket.close();
    };
  }, []);

  // Get bot move from API
  const getBotMove = async (fen) => {
    setIsThinking(true);
    try {
      // Try Lichess API
      const lichessResponse = await fetch(`https://lichess.org/api/cloud-eval?fen=${encodeURIComponent(fen)}&multiPv=1`, {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
        },
      });

      if (lichessResponse.ok) {
        const data = await lichessResponse.json();
        if (data.pvs && data.pvs[0] && data.pvs[0].moves) {
          const bestMove = data.pvs[0].moves.split(' ')[0];
          return {
            from: bestMove.slice(0, 2),
            to: bestMove.slice(2, 4),
            promotion: bestMove.length > 4 ? bestMove.slice(4) : 'q'
          };
        }
      }

      // Fallback to random move if API fails
      return getRandomMove();
    } catch (error) {
      console.error('Bot API error:', error);
      return getRandomMove();
    } finally {
      setIsThinking(false);
    }
  };

  // Fallback random move
  const getRandomMove = () => {
    const possibleMoves = game.moves({ verbose: true });
    if (possibleMoves.length === 0) return null;
    
    // Add some strategy based on difficulty
    let movesToConsider = possibleMoves;
    
    if (botDifficulty >= 5) {
      // Prefer captures
      const captures = possibleMoves.filter(move => move.captured);
      if (captures.length > 0) {
        movesToConsider = captures;
      }
    }
    
    if (botDifficulty >= 7) {
      // Prefer moves that give check
      const checkMoves = possibleMoves.filter(move => {
        const testGame = new Chess(game.fen());
        testGame.move(move);
        return isInCheck(testGame);
      });
      if (checkMoves.length > 0) {
        movesToConsider = checkMoves;
      }
    }
    
    const randomMove = movesToConsider[Math.floor(Math.random() * movesToConsider.length)];
    return {
      from: randomMove.from,
      to: randomMove.to,
      promotion: randomMove.promotion || 'q'
    };
  };

  // Make bot move
  const makeBotMove = async () => {
    if (gameMode !== 'bot' || currentTurn !== 'black' || gameOver) return;

    const botMove = await getBotMove(game.fen());
    if (!botMove) return;

    const gameCopy = new Chess(game.fen());
    const move = gameCopy.move(botMove);
    
    if (move) {
      setGame(gameCopy);
      setCurrentTurn('white');
      
      // Check for game over using helper function
      if (isGameOverCheck(gameCopy)) {
        setGameOver(true);
        if (isCheckmateCheck(gameCopy)) {
          setWinner('black');
        } else {
          setWinner('draw');
        }
      }
    }
  };

  // Watch for bot's turn
  useEffect(() => {
    if (gameMode === 'bot' && currentTurn === 'black' && !gameOver) {
      const timer = setTimeout(() => {
        makeBotMove();
      }, 1000); // 1 second delay for better UX
      
      return () => clearTimeout(timer);
    }
  }, [gameMode, currentTurn, game.fen(), gameOver]);

  // Join a room (multiplayer)
  const joinRoom = () => {
    console.log(`🚪 Attempting to join room: ${roomId}`);
    if (socket && roomId.trim()) {
      setGameMode('multiplayer');
      socket.emit('joinRoom', roomId.trim());
    } else {
      console.log('❌ Cannot join room: socket not ready or empty room ID');
    }
  };

  // Show difficulty selection menu
  const showDifficultyMenu = () => {
    setGameMode('difficulty');
  };

  // Start bot game with selected difficulty
  const startBotGameWithDifficulty = (difficulty) => {
    setBotDifficulty(difficulty);
    setGameMode('bot');
    setGame(new Chess());
    setGameStarted(true);
    setGameOver(false);
    setWinner(null);
    setPlayerColor('white');
    setCurrentTurn('white');
  };

  // Back to menu
  const backToMenu = () => {
    setGameMode('menu');
    setGameStarted(false);
    setGame(new Chess());
    setGameOver(false);
    setWinner(null);
    setPlayerColor('white');
    setCurrentTurn('white');
  };

  // Handle piece drop
  function onDrop(source, target) {
    if (gameOver) return false;
    
    // Multiplayer mode
    if (gameMode === 'multiplayer') {
      if (!gameStarted) return false;
      
      if (currentTurn !== playerColor) {
        alert("It's not your turn!");
        return false;
      }

      const gameCopy = new Chess(game.fen());
      const move = gameCopy.move({
        from: source,
        to: target,
        promotion: 'q',
      });
      
      if (move === null) return false;

      if (socket) {
        socket.emit('makeMove', {
          roomId,
          move: {
            from: source,
            to: target,
            promotion: 'q',
          }
        });
      }
      return true;
    }
    
    // Bot mode
    if (gameMode === 'bot') {
      if (currentTurn !== 'white') return false;

      const gameCopy = new Chess(game.fen());
      const move = gameCopy.move({
        from: source,
        to: target,
        promotion: 'q',
      });
      
      if (move === null) return false;

      setGame(gameCopy);
      setCurrentTurn('black');
      
      // Check for game over using helper function
      if (isGameOverCheck(gameCopy)) {
        setGameOver(true);
        if (isCheckmateCheck(gameCopy)) {
          setWinner('white');
        } else {
          setWinner('draw');
        }
      }
      
      return true;
    }

    return false;
  }

  // Reset the game
  function restartGame() {
    if (gameMode === 'multiplayer' && gameStarted) {
      alert("Cannot restart during multiplayer game!");
      return;
    }
    
    if (gameMode === 'bot') {
      startBotGameWithDifficulty(botDifficulty);
    } else {
      setGame(new Chess());
      setGameOver(false);
      setWinner(null);
    }
  }

  // Listen for Enter key press to restart the game
  useEffect(() => {
    function handleKeyPress(event) {
      if (event.key === 'Enter') {
        restartGame();
      }
    }
    window.addEventListener('keydown', handleKeyPress);
    return () => {
      window.removeEventListener('keydown', handleKeyPress);
    };
  }, [gameMode, gameStarted, botDifficulty]);

  // Get difficulty description
  const getDifficultyDescription = (level) => {
    if (level <= 2) return "Beginner - Makes random moves";
    if (level <= 4) return "Easy - Sometimes makes good moves";
    if (level <= 6) return "Medium - Prefers captures";
    if (level <= 8) return "Hard - Strategic thinking";
    return "Expert - Very challenging";
  };

  const getDifficultyEmoji = (level) => {
    if (level <= 2) return "😊";
    if (level <= 4) return "🙂";
    if (level <= 6) return "🤔";
    if (level <= 8) return "😤";
    return "🔥";
  };

  return (
    <div className="app">
      <div className="header">
        <img src="https://media.geeksforgeeks.org/wp-content/cdn-uploads/20210420155809/gfg-new-logo.png" 
        alt="Game Image" className="game-image" />
        <div className="game-info">
          <h1>Chess Game</h1>
          <p>Status: {connectionStatus}</p>
          {gameMode === 'multiplayer' && playerColor && <p>You are playing as: {playerColor}</p>}
          {gameMode === 'bot' && <p>You are playing as: white vs AI Bot (Level {botDifficulty})</p>}
          {gameStarted && <p>Current turn: {currentTurn}</p>}
          {isThinking && <p>🤖 Bot is thinking...</p>}
        </div>
      </div>
      
      {gameMode === 'menu' && (
        <div className="menu">
          <h2>Choose Game Mode</h2>
          <div className="menu-buttons">
            <button onClick={() => setGameMode('multiplayer')} className="mode-btn">
              🌐 Multiplayer
            </button>
            <button onClick={showDifficultyMenu} className="mode-btn">
              🤖 Play vs AI Bot
            </button>
          </div>
        </div>
      )}

      {gameMode === 'difficulty' && (
        <div className="difficulty-menu">
          <h2>Choose Bot Difficulty</h2>
          <p className="difficulty-subtitle">Select your challenge level:</p>
          <div className="difficulty-grid">
            {[1,2,3,4,5,6,7,8,9,10].map(level => (
              <div key={level} className="difficulty-card">
                <button 
                  onClick={() => startBotGameWithDifficulty(level)}
                  className="difficulty-btn"
                >
                  <div className="difficulty-level">
                    <span className="level-emoji">{getDifficultyEmoji(level)}</span>
                    <span className="level-number">Level {level}</span>
                  </div>
                  <div className="difficulty-desc">
                    {getDifficultyDescription(level)}
                  </div>
                </button>
              </div>
            ))}
          </div>
          <button onClick={backToMenu} className="back-btn">
            ← Back to Menu
          </button>
        </div>
      )}

      {gameMode === 'multiplayer' && !gameStarted && (
        <div className="lobby">
          <input
            type="text"
            placeholder="Enter room ID"
            value={roomId}
            onChange={(e) => setRoomId(e.target.value)}
          />
          <button onClick={joinRoom}>Join Room</button>
          <button onClick={backToMenu} className="back-btn">Back to Menu</button>
        </div>
      )}

      {(gameStarted || gameMode === 'bot') && (
        <div className="game-controls">
          <button onClick={backToMenu} className="back-btn">Back to Menu</button>
          {gameMode === 'bot' && (
            <div className="bot-controls">
              <span className="bot-info">
                Playing vs Bot Level {botDifficulty} {getDifficultyEmoji(botDifficulty)}
              </span>
              <button onClick={restartGame} className="restart-btn">
                🔄 New Game
              </button>
            </div>
          )}
        </div>
      )}

      <div className="chessboard-container">
        <Chessboard 
          position={game.fen()} 
          onPieceDrop={onDrop}
          boardOrientation={gameMode === 'multiplayer' && playerColor === 'black' ? 'black' : 'white'}
        />
        {gameOver && (
          <div className="game-over">
            <p>Game Over</p>
            <p>Winner: {winner}</p>
            <p>Press Enter to restart</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;