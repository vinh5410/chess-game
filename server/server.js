const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const { Chess } = require('chess.js');
const cors = require('cors');

const app = express();
app.use(cors());

const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: ["http://localhost:3000", "http://127.0.0.1:3000"],
    methods: ["GET", "POST"],
    credentials: true
  }
});

// Store game rooms
const gameRooms = new Map();

io.on('connection', (socket) => {
  console.log('🔌 User connected:', socket.id);

  // Join a game room
  socket.on('joinRoom', (roomId) => {
    console.log(`🚪 Player ${socket.id} trying to join room: ${roomId}`);
    
    socket.join(roomId);
    
    if (!gameRooms.has(roomId)) {
      gameRooms.set(roomId, {
        game: new Chess(),
        players: [],
        currentTurn: 'white'
      });
      console.log(`🆕 Created new room: ${roomId}`);
    }

    const room = gameRooms.get(roomId);
    console.log(`📊 Room ${roomId} status:`, {
      playersCount: room.players.length,
      players: room.players.map(p => ({ id: p.id, color: p.color }))
    });
    
    // Check if player already in room
    const existingPlayer = room.players.find(p => p.id === socket.id);
    if (existingPlayer) {
      console.log(`🔄 Player ${socket.id} rejoining as ${existingPlayer.color}`);
      socket.emit('playerAssigned', { color: existingPlayer.color, roomId });
      return;
    }
    
    // Assign player color
    if (room.players.length === 0) {
      room.players.push({ id: socket.id, color: 'white' });
      console.log(`⚪ Assigned ${socket.id} as WHITE player`);
      socket.emit('playerAssigned', { color: 'white', roomId });
    } else if (room.players.length === 1) {
      room.players.push({ id: socket.id, color: 'black' });
      console.log(`⚫ Assigned ${socket.id} as BLACK player`);
      socket.emit('playerAssigned', { color: 'black', roomId });
      
      // Start game when both players joined
      console.log(`🎮 Starting game in room ${roomId}`);
      io.to(roomId).emit('gameStart', {
        position: room.game.fen(),
        turn: room.currentTurn
      });
    } else {
      console.log(`❌ Room ${roomId} is full!`);
      socket.emit('roomFull');
      return;
    }

    // Send current game state - FIX: Use isGameOver() instead of game_over()
    socket.emit('gameState', {
      position: room.game.fen(),
      turn: room.game.turn() === 'w' ? 'white' : 'black',
      gameOver: room.game.isGameOver()
    });

    console.log(`✅ Player ${socket.id} successfully joined room ${roomId}`);
  });

  // Handle moves
  socket.on('makeMove', ({ roomId, move }) => {
    console.log(`🎯 Move attempt in room ${roomId}:`, move);
    
    const room = gameRooms.get(roomId);
    if (!room) {
      console.log(`❌ Room ${roomId} not found`);
      socket.emit('invalidMove', 'Room not found');
      return;
    }

    const player = room.players.find(p => p.id === socket.id);
    if (!player) {
      console.log(`❌ Player ${socket.id} not found in room`);
      socket.emit('invalidMove', 'Player not in room');
      return;
    }

    // Check if it's player's turn
    const currentTurn = room.game.turn() === 'w' ? 'white' : 'black';
    if (player.color !== currentTurn) {
      console.log(`❌ Wrong turn: ${player.color} tried to move on ${currentTurn}'s turn`);
      socket.emit('invalidMove', 'Not your turn');
      return;
    }

    // Try to make the move
    try {
      const moveResult = room.game.move(move);
      if (moveResult === null) {
        console.log(`❌ Invalid move:`, move);
        socket.emit('invalidMove', 'Invalid move');
        return;
      }

      // Update turn
      const newTurn = room.game.turn() === 'w' ? 'white' : 'black';
      
      // Check for game over - FIX: Use correct methods
      let winner = null;
      if (room.game.isGameOver()) {
        if (room.game.isCheckmate()) {
          winner = currentTurn; // Current player won (made the winning move)
        } else if (room.game.isStalemate() || room.game.isDraw()) {
          winner = 'draw';
        }
        console.log(`🏆 Game over! Winner: ${winner}`);
      }

      // Broadcast the move to all players in room
      io.to(roomId).emit('moveMade', {
        move: moveResult,
        position: room.game.fen(),
        turn: newTurn,
        gameOver: room.game.isGameOver(),
        winner: winner
      });

      console.log(`✅ Move successful: ${moveResult.san}`);
    } catch (error) {
      console.log(`❌ Move error:`, error.message);
      socket.emit('invalidMove', error.message);
    }
  });

  // Handle disconnect
  socket.on('disconnect', () => {
    console.log('🔌 User disconnected:', socket.id);
    
    // Remove player from all rooms and notify other players
    for (const [roomId, room] of gameRooms.entries()) {
      const playerIndex = room.players.findIndex(p => p.id === socket.id);
      if (playerIndex !== -1) {
        room.players.splice(playerIndex, 1);
        socket.to(roomId).emit('playerDisconnected');
        console.log(`👋 Player ${socket.id} left room ${roomId}`);
        
        // Remove empty rooms
        if (room.players.length === 0) {
          gameRooms.delete(roomId);
          console.log(`🗑️ Room ${roomId} deleted - no players left`);
        }
        break;
      }
    }
  });

  // Add error handling
  socket.on('error', (error) => {
    console.error('Socket error:', error);
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`🚀 Chess server running on port ${PORT}`);
  console.log(`🌐 CORS enabled for: http://localhost:3000`);
});